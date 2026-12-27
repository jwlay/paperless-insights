import { useMemo, useState, type ReactNode } from 'react'
import { Trash2 } from 'lucide-react'
import { Field, OptionPicker, Select } from '@/components/form'
import { FilterBuilder } from '@/components/FilterBuilder'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useApp } from '@/context/AppContext'
import { currenciesOf } from '@/core/aggregate'
import { idsOf } from '@/core/catalog'
import { download } from '@/core/csv'
import { matches } from '@/core/filter'
import { fromPortable, toPortable } from '@/core/portable'
import type { Settings } from '@/core/schema'
import { describeChanges, mergeImport, mergeLayers, parseSettings } from '@/core/settings'
import { formatCount } from '@/lib/format'

const SCHEMA_URL = 'https://raw.githubusercontent.com/jwlay/paperless-insights/main/docs/insights.schema.json'
const LOCALES = ['en-US', 'en-GB', 'de-DE', 'de-CH', 'de-AT', 'fr-FR', 'it-IT', 'es-ES', 'nl-NL', 'pt-BR', 'pl-PL', 'sv-SE', 'ja-JP', 'zh-CN']

function Section({ title, about, children }: { title: string; about: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-base font-semibold">{title}</h3>
        <p className="text-sm text-muted-foreground">{about}</p>
      </div>
      {children}
    </section>
  )
}

const useTagOptions = () => {
  const { all, catalog } = useApp()
  return useMemo(() => {
    const counts = new Map<string, number>()
    for (const doc of all) for (const id of idsOf(doc, 'tags')) counts.set(id, (counts.get(id) ?? 0) + 1)
    return catalog.byRef.get('tags')!.options.map((o) => ({ ...o, count: counts.get(o.id) ?? 0 }))
  }, [all, catalog])
}

function TotalsTab() {
  const { settings, updateSettings, all, catalog } = useApp()
  const excluded = settings.excluded ?? []
  const count = excluded.length ? all.filter((d) => matches(d, excluded, catalog)).length : 0
  const links = catalog.fields.filter((f) => f.type === 'link')
  const once = settings.linkedOnce
  return (
    <>
      <Section title="Left out of totals" about="Documents that match all of these are never added up, such as copies or quotes. The overview says how many there are.">
        <FilterBuilder filter={excluded} docs={all} addLabel="Add condition" onChange={(next) => updateSettings({ excluded: next })} />
        {excluded.length > 0 && <p className="text-sm">Matches {formatCount(count)} {count === 1 ? 'document' : 'documents'}.</p>}
      </Section>
      <Section title="Linked documents" about="When an invoice, its receipt and its reminder are linked in Paperless, count only one of them.">
        {links.length === 0 ? (
          <p className="text-sm">There is no document link field in Paperless.</p>
        ) : (
          <div className="flex flex-wrap gap-3">
            <Select aria-label="Link field" value={once?.field ?? ''} onChange={(e) => updateSettings({ linkedOnce: e.target.value ? { field: e.target.value, keep: once?.keep ?? 'oldest' } : undefined })}>
              <option value="">Count every document</option>
              {links.map((f) => <option key={f.ref} value={f.ref}>Count once if linked by {f.label}</option>)}
            </Select>
            {once && (
              <Select aria-label="Which one counts" value={once.keep} onChange={(e) => updateSettings({ linkedOnce: { ...once, keep: e.target.value as typeof once.keep } })}>
                <option value="oldest">Keep the oldest</option>
                <option value="newest">Keep the newest</option>
                <option value="largest">Keep the largest amount</option>
              </Select>
            )}
          </div>
        )}
      </Section>
    </>
  )
}

function CurrencyTab() {
  const { settings, updateSettings, all, catalog } = useApp()
  const currencies = useMemo(
    () => [...new Set(catalog.fields.filter((f) => f.type === 'money').flatMap((f) => currenciesOf(all, f.ref)))],
    [catalog, all],
  )
  const [rows, setRows] = useState(() => (settings.rates ?? []).map((r) => ({ currency: r.currency, period: r.period ?? '', rate: String(r.rate) })))
  const [base, setBase] = useState(settings.baseCurrency ?? '')
  const valid = (r: (typeof rows)[number]) => /^[A-Z]{3}$/.test(r.currency) && /^(\d{4}(-\d{2})?)?$/.test(r.period) && Number(r.rate.replace(',', '.')) > 0
  const change = (next: typeof rows) => {
    setRows(next)
    updateSettings({
      rates: next.filter(valid).map((r) => ({ currency: r.currency, ...(r.period && { period: r.period }), rate: Number(r.rate.replace(',', '.')) })),
    })
  }
  const set = (i: number, patch: Partial<(typeof rows)[number]>) => change(rows.map((r, n) => (n === i ? { ...r, ...patch } : r)))
  return (
    <>
      <Section title="Base currency" about="Cards can convert everything into this currency. Without one, amounts in different currencies are never added.">
        <Input
          aria-label="Base currency"
          list="known-currencies"
          maxLength={3}
          placeholder="None"
          className="w-28 bg-card"
          value={base}
          onChange={(e) => {
            const next = e.target.value.toUpperCase()
            setBase(next)
            if (next === '' || /^[A-Z]{3}$/.test(next)) updateSettings({ baseCurrency: next || undefined })
          }}
        />
        <datalist id="known-currencies">{currencies.map((c) => <option key={c} value={c} />)}</datalist>
      </Section>
      <Section title="Exchange rates" about={`What one unit is worth${settings.baseCurrency ? ` in ${settings.baseCurrency}` : ''}. The most specific period wins: a month, then a year, then any time.`}>
        <ul className="space-y-2">
          {rows.map((r, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2 text-sm">
              1
              <Input aria-label="Currency" list="known-currencies" maxLength={3} className="w-20 bg-card" value={r.currency} onChange={(e) => set(i, { currency: e.target.value.toUpperCase() })} />
              is
              <Input aria-label="Rate" inputMode="decimal" className="w-28 bg-card" value={r.rate} onChange={(e) => set(i, { rate: e.target.value })} />
              in
              <Input aria-label="Year or month" placeholder="any time" className="w-28 bg-card" value={r.period} onChange={(e) => set(i, { period: e.target.value })} />
              <Button variant="ghost" size="icon" aria-label={`Remove rate for ${r.currency || 'new currency'}`} onClick={() => change(rows.filter((_, n) => n !== i))}><Trash2 /></Button>
              {!valid(r) && <span className="text-destructive">Needs a currency code, a rate above 0, and a period like 2025 or 2025-03</span>}
            </li>
          ))}
        </ul>
        <Button variant="outline" onClick={() => setRows([...rows, { currency: currencies.find((c) => c !== settings.baseCurrency && !rows.some((r) => r.currency === c)) ?? '', period: '', rate: '' }])}>Add rate</Button>
      </Section>
    </>
  )
}

function TagsTab() {
  const { settings, updateSettings } = useApp()
  const options = useTagOptions()
  const sets = settings.tagSets ?? []
  const rename = (from: string, to: string) => {
    // Cards refer to a set by name, so they have to follow.
    const follow = <T,>(value: T): T => JSON.parse(JSON.stringify(value).replaceAll(JSON.stringify(`set:${from}`), JSON.stringify(`set:${to}`)))
    updateSettings({
      tagSets: sets.map((s) => (s.name === from ? { ...s, name: to } : s)),
      ...(settings.dashboards && { dashboards: follow(settings.dashboards) }),
    })
  }
  const freeName = () => {
    let n = sets.length + 1
    while (sets.some((s) => s.name === `Tag set ${n}`)) n += 1
    return `Tag set ${n}`
  }
  return (
    <>
      <Section title="Tag sets" about="Tags that belong together, such as all your categories or all people. Cards can group by a set and ignore every other tag.">
        <ul className="space-y-4">
          {sets.map((s) => (
            <li key={s.name} className="space-y-2 border-l-2 pl-3">
              <div className="flex gap-2">
                <Input
                  aria-label={`Name of ${s.name}`}
                  className="bg-card"
                  defaultValue={s.name}
                  onBlur={(e) => {
                    const name = e.target.value.trim()
                    if (!name || (name !== s.name && sets.some((o) => o.name === name))) e.target.value = s.name
                    else if (name !== s.name) rename(s.name, name)
                  }}
                />
                <Button variant="ghost" size="icon" aria-label={`Remove ${s.name}`} onClick={() => updateSettings({ tagSets: sets.filter((o) => o !== s) }, `Removed “${s.name}”`)}><Trash2 /></Button>
              </div>
              <OptionPicker label={`Tags in ${s.name}`} options={options} chosen={s.tags} onChange={(tags) => updateSettings({ tagSets: sets.map((o) => (o === s ? { ...s, tags } : o)) })} />
            </li>
          ))}
        </ul>
        <Button variant="outline" onClick={() => updateSettings({ tagSets: [...sets, { name: freeName(), tags: [] }] })}>Add tag set</Button>
      </Section>
      <Section title="Hidden in the table" about="Tags used only by your workflow. Filters and the document details still show them.">
        <OptionPicker label="Hidden tags" options={options} chosen={settings.hiddenTags ?? []} onChange={(hiddenTags) => updateSettings({ hiddenTags })} />
      </Section>
    </>
  )
}

function RulesTab() {
  const { settings, updateSettings, all, catalog } = useApp()
  const rules = settings.requiredMetadata ?? []
  const fields = catalog.fields.filter((f) => !['title', 'fileName', 'added', 'modified', 'missing', 'pageCount'].includes(f.ref)).map((f) => ({ id: f.ref, label: f.label }))
  const set = (i: number, patch: Partial<(typeof rules)[number]>) => updateSettings({ requiredMetadata: rules.map((r, n) => (n === i ? { ...r, ...patch } : r)) })
  return (
    <Section title="Required metadata" about="Say what a kind of document must have, for example that every invoice needs an amount. Documents without it are flagged as missing metadata.">
      <ul className="space-y-5">
        {rules.map((rule, i) => (
          <li key={i} className="space-y-2 border-l-2 pl-3">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm font-semibold">{rule.when.length ? 'Documents where' : 'All documents'}</p>
                <FilterBuilder filter={rule.when} docs={all} addLabel="Add condition" onChange={(when) => set(i, { when })} />
              </div>
              <Button variant="ghost" size="icon" aria-label={`Remove rule ${i + 1}`} onClick={() => updateSettings({ requiredMetadata: rules.filter((_, n) => n !== i) }, 'Removed the rule')}><Trash2 /></Button>
            </div>
            <p className="text-sm font-semibold">need</p>
            <OptionPicker label="Required fields" options={fields} chosen={rule.fields} onChange={(next) => set(i, { fields: next })} />
          </li>
        ))}
      </ul>
      <Button variant="outline" onClick={() => updateSettings({ requiredMetadata: [...rules, { when: [], fields: [] }] })}>Add rule</Button>
    </Section>
  )
}

function DisplayTab() {
  const { settings, updateSettings } = useApp()
  const display = settings.display ?? {}
  const set = (patch: Partial<typeof display>) => updateSettings({ display: { ...display, ...patch } })
  const names = useMemo(() => new Intl.DisplayNames('en', { type: 'language' }), [])
  const locales = display.locale && !LOCALES.includes(display.locale) ? [display.locale, ...LOCALES] : LOCALES
  return (
    <Section title="Display" about="How dates, numbers and colours look in this browser. The interface itself is in English.">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Dates and numbers">
          {(id) => (
            <Select id={id} className="w-full" value={display.locale ?? ''} onChange={(e) => set({ locale: e.target.value || undefined })}>
              <option value="">As in this browser</option>
              {locales.map((l) => <option key={l} value={l}>{names.of(l)}</option>)}
            </Select>
          )}
        </Field>
        <Field label="Theme">
          {(id) => (
            <Select id={id} className="w-full" value={display.theme ?? ''} onChange={(e) => set({ theme: (e.target.value || undefined) as typeof display.theme })}>
              <option value="">As in the system</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </Select>
          )}
        </Field>
        <Field label="Week starts on">
          {(id) => (
            <Select id={id} className="w-full" value={display.weekStart ?? 1} onChange={(e) => set({ weekStart: Number(e.target.value) as 0 | 1 | 6 })}>
              <option value={1}>Monday</option>
              <option value={0}>Sunday</option>
              <option value={6}>Saturday</option>
            </Select>
          )}
        </Field>
        <Field label="CSV files separate columns with" hint="Spreadsheets in languages with decimal commas expect semicolons.">
          {(id) => (
            <Select id={id} className="w-full" value={display.csvSeparator ?? ','} onChange={(e) => set({ csvSeparator: e.target.value as ',' | ';' })}>
              <option value=",">Comma</option>
              <option value=";">Semicolon</option>
            </Select>
          )}
        </Field>
      </div>
    </Section>
  )
}

function SetupTab() {
  const { settings, own, fileSettings, hasFile, dashboards, catalog, replaceSettings } = useApp()
  const [incoming, setIncoming] = useState<{ settings: Settings; problems: string[] } | null>(null)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<'merge' | 'replace'>('merge')
  const [done, setDone] = useState(false)

  const next = useMemo(() => {
    if (!incoming) return null
    if (mode === 'replace') return incoming.settings
    const merged = mergeImport(settings, incoming.settings)
    // What the mounted file already says needn't be stored again.
    return Object.fromEntries(
      Object.entries(merged).filter(([key, value]) => key === 'version' || JSON.stringify(value) !== JSON.stringify(fileSettings[key as keyof Settings])),
    ) as Settings
  }, [incoming, mode, settings, fileSettings])
  const changes = next ? describeChanges(settings, mergeLayers(fileSettings, next)) : []

  async function read(file: File | undefined) {
    setIncoming(null)
    setError('')
    setDone(false)
    if (!file) return
    try {
      const { settings: parsed, problems } = parseSettings(JSON.parse(await file.text()))
      const resolved = fromPortable(parsed, catalog)
      setIncoming({ settings: resolved.settings, problems: [...problems, ...resolved.notFound.map((n) => `${n} was not found in Paperless`)] })
    } catch (cause) {
      setError(cause instanceof SyntaxError ? 'This file is not valid JSON.' : 'This file could not be read.')
    }
  }

  return (
    <>
      <Section title="Export" about="Everything you set up here, in one file: dashboards, views, columns and rules, by name. It holds no documents and no sign-in.">
        <Button
          variant="outline"
          onClick={() => {
            const file = { $schema: SCHEMA_URL, ...toPortable({ ...settings, dashboards }, catalog) }
            download('insights.json', JSON.stringify(file, null, 2), 'application/json')
          }}
        >
          Export setup
        </Button>
      </Section>
      <Section title="Import" about="Load an exported file, for example on another device. You see what changes before it does.">
        <input type="file" accept=".json,application/json" aria-label="Setup file" className="block text-sm" onChange={(e) => void read(e.target.files?.[0])} />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {incoming && !done && (
          <div className="space-y-3 rounded-lg border p-3 text-sm">
            <fieldset className="flex flex-wrap gap-4">
              <legend className="sr-only">How to import</legend>
              <label className="flex gap-2"><input type="radio" name="mode" className="accent-primary" checked={mode === 'merge'} onChange={() => setMode('merge')} />Add to what is here</label>
              <label className="flex gap-2"><input type="radio" name="mode" className="accent-primary" checked={mode === 'replace'} onChange={() => setMode('replace')} />Replace everything</label>
            </fieldset>
            {changes.length ? <ul className="list-disc pl-5">{changes.map((c) => <li key={c}>{c}</li>)}</ul> : <p>This file changes nothing.</p>}
            {incoming.problems.length > 0 && (
              <div className="border-l-[3px] border-flag pl-3">
                <p className="font-semibold">Not usable as it is</p>
                <ul>{incoming.problems.map((p) => <li key={p}>{p}</li>)}</ul>
              </div>
            )}
            <Button
              disabled={!changes.length}
              onClick={() => {
                replaceSettings(next!, 'The setup was imported')
                setDone(true)
              }}
            >
              Import setup
            </Button>
          </div>
        )}
        {done && <p role="status" className="text-sm">The setup was imported.</p>}
      </Section>
      <Section
        title="Reset"
        about={hasFile ? 'Forgets your changes in this browser and returns to the setup shared by the server.' : 'Forgets your changes in this browser and returns to the defaults.'}
      >
        <Button variant="outline" disabled={Object.keys(own).length <= 1} onClick={() => replaceSettings({ version: 1 }, 'Everything was reset')}>
          Reset to {hasFile ? 'the shared setup' : 'defaults'}
        </Button>
      </Section>
    </>
  )
}

const TABS = [
  ['totals', 'Totals', TotalsTab],
  ['currencies', 'Currencies', CurrencyTab],
  ['tags', 'Tags', TagsTab],
  ['rules', 'Required metadata', RulesTab],
  ['display', 'Display', DisplayTab],
  ['setup', 'Export and import', SetupTab],
] as const

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex h-[85vh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="text-lg">Settings</DialogTitle>
          <DialogDescription>Changes apply at once and are kept in this browser. Nothing in Paperless is changed.</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="totals" className="min-h-0 flex-1 gap-4">
          <TabsList variant="line" className="h-auto! flex-wrap justify-start">
            {TABS.map(([id, label]) => <TabsTrigger key={id} value={id} className="flex-none">{label}</TabsTrigger>)}
          </TabsList>
          {TABS.map(([id, , Content]) => (
            <TabsContent key={id} value={id} className="min-h-0 space-y-8 overflow-y-auto px-1 pb-2"><Content /></TabsContent>
          ))}
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}
