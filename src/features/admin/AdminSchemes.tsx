import { useState } from "react"

import { api } from "@/api/client"
import { useResource } from "@/api/hooks"
import type { Meta } from "@/api/types"
import { Icon } from "@/components/ui/Icon"
import { useTr } from "@/i18n/tr"

export type Scheme = {
  code: string
  name: string
  nameHi: string
  nameEn: string
  department: string
  departmentCode: string
  category: string | null
  maxProjectCost: number | null
  subsidyPercent: number | null
  slaDays: number
  active: boolean
  applications: number
}

type Draft = {
  code: string
  nameHi: string
  nameEn: string
  departmentCode: string
  category: "livelihood" | "entitlement" | "credit" | "skill"
  maxProjectCost: string
  subsidyPercent: string
  slaDays: string
  active: boolean
}

const CATEGORIES: ["livelihood" | "entitlement" | "credit" | "skill", string][] = [
  ["livelihood", "आजीविका (Livelihood)"],
  ["entitlement", "अधिकार (Entitlement)"],
  ["credit", "ऋण (Credit)"],
  ["skill", "कौशल (Skill)"],
]

const emptyDraft = (defaultDept: string): Draft => ({
  code: "",
  nameHi: "",
  nameEn: "",
  departmentCode: defaultDept,
  category: "livelihood",
  maxProjectCost: "",
  subsidyPercent: "50",
  slaDays: "15",
  active: true,
})

const toDraft = (s: Scheme): Draft => ({
  code: s.code,
  nameHi: s.nameHi,
  nameEn: s.nameEn,
  departmentCode: s.departmentCode,
  category: (s.category as Draft["category"]) || "livelihood",
  maxProjectCost: s.maxProjectCost === null ? "" : String(s.maxProjectCost),
  subsidyPercent: s.subsidyPercent === null ? "0" : String(s.subsidyPercent),
  slaDays: String(s.slaDays),
  active: s.active,
})

/** The scheme master (master_schemes): search, add, edit, deactivate, or remove schemes. */
export function AdminSchemes({ onNotify }: { onNotify?: (message: string) => void }) {
  const tr = useTr()
  const { data, setData, loading, error } = useResource<Scheme[]>("/schemes")
  const { data: meta } = useResource<Meta>("/meta")
  const schemes = data ?? []
  const departmentsList = meta?.departments ?? []
  const defaultDept = departmentsList[0]?.code ?? schemes[0]?.departmentCode ?? "FISH"

  const [q, setQ] = useState("")
  const [selected, setSelected] = useState<string>()
  const [creating, setCreating] = useState(false)

  const departmentCount = new Set(schemes.map((s) => s.departmentCode)).size
  const visible = schemes.filter((s) =>
    `${s.name} ${s.nameEn} ${s.code} ${s.department}`.toLowerCase().includes(q.toLowerCase()),
  )
  const scheme = creating ? undefined : (schemes.find((s) => s.code === selected) ?? visible[0])

  const deptOptions =
    departmentsList.length > 0
      ? departmentsList
      : Array.from(new Map(schemes.map((s) => [s.departmentCode, s.department])).entries()).map(
          ([code, name]) => ({ code, name }),
        )

  return (
    <div className="admin-grid">
      <section className="card scheme-master">
        <div className="card-head">
          <div>
            <h3>{tr("योजनाएँ")}</h3>
            <p>
              {loading
                ? tr("लोड हो रहा है…")
                : tr("{{n}} सक्रिय • {{d}} विभाग", {
                    n: schemes.filter((s) => s.active).length,
                    d: departmentCount,
                  })}
            </p>
          </div>
          <button type="button" className="primary" onClick={() => setCreating(true)}>
            <Icon name="plus" size={14} /> {tr("नई योजना")}
          </button>
        </div>
        <label className="admin-search">
          <Icon name="search" size={16} />
          <input
            placeholder={tr("योजना खोजें...")}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        {error && <p className="empty-note">{error}</p>}
        {visible.map((s) => (
          <button
            key={s.code}
            className={!creating && scheme?.code === s.code ? "active" : ""}
            onClick={() => {
              setCreating(false)
              setSelected(s.code)
            }}
          >
            <span className="scheme-glyph">
              <Icon name="scheme" size={17} />
            </span>
            <div>
              <strong>{s.name}</strong>
              <small>{s.department}</small>
            </div>
            <span className={`status ${s.active ? "green" : "amber"}`}>
              {s.active ? tr("सक्रिय") : tr("निष्क्रिय")}
            </span>
            <Icon name="chevron" size={16} />
          </button>
        ))}
      </section>

      {(creating || scheme) && (
        <SchemeEditor
          key={creating ? "new" : scheme!.code}
          creating={creating}
          scheme={scheme}
          defaultDept={defaultDept}
          deptOptions={deptOptions}
          onCancelCreate={() => setCreating(false)}
          onSaved={(saved, message, isNew) => {
            if (isNew) {
              setData([saved, ...schemes])
              setCreating(false)
              setSelected(saved.code)
            } else {
              setData(schemes.map((item) => (item.code === saved.code ? saved : item)))
            }
            onNotify?.(message)
          }}
          onDeleted={(code, message) => {
            const remaining = schemes.filter((item) => item.code !== code)
            setData(remaining)
            setSelected(remaining[0]?.code)
            onNotify?.(message)
          }}
        />
      )}
    </div>
  )
}

function SchemeEditor({
  creating,
  scheme,
  defaultDept,
  deptOptions,
  onCancelCreate,
  onSaved,
  onDeleted,
}: {
  creating: boolean
  scheme?: Scheme
  defaultDept: string
  deptOptions: { code: string; name: string }[]
  onCancelCreate: () => void
  onSaved: (scheme: Scheme, message: string, isNew: boolean) => void
  onDeleted: (code: string, message: string) => void
}) {
  const tr = useTr()
  const [draft, setDraft] = useState<Draft>(() =>
    creating || !scheme ? emptyDraft(defaultDept) : toDraft(scheme),
  )
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState("")
  const [confirmDelete, setConfirmDelete] = useState(false)

  const save = async () => {
    setFormError("")
    setBusy(true)
    const body = {
      ...(creating ? { code: draft.code.trim().toUpperCase() } : {}),
      nameHi: draft.nameHi.trim(),
      nameEn: draft.nameEn.trim(),
      departmentCode: draft.departmentCode,
      category: draft.category,
      maxProjectCost: draft.maxProjectCost === "" ? null : Number(draft.maxProjectCost),
      subsidyPercent: Number(draft.subsidyPercent || 0),
      slaDays: Number(draft.slaDays || 15),
      active: draft.active,
    }
    try {
      if (creating) {
        const res = await api<{ scheme: Scheme; message: string }>("/schemes", { body })
        onSaved(res.scheme, res.message, true)
      } else if (scheme) {
        const res = await api<{ scheme: Scheme; message: string }>(
          `/schemes/${encodeURIComponent(scheme.code)}`,
          { method: "PUT", body },
        )
        onSaved(res.scheme, res.message, false)
      }
    } catch (e) {
      setFormError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!scheme) return
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    setFormError("")
    setBusy(true)
    try {
      const res = await api<{ deleted: boolean; message: string }>(
        `/schemes/${encodeURIComponent(scheme.code)}`,
        { method: "DELETE" },
      )
      onDeleted(scheme.code, res.message)
    } catch (e) {
      setFormError((e as Error).message)
      setConfirmDelete(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card scheme-editor">
      <div className="card-head">
        <div>
          <h3>{creating ? tr("नई योजना जोड़ें") : scheme!.name}</h3>
          <p>
            {creating
              ? tr("मास्टर सूची में नई योजना दर्ज करें")
              : `${scheme!.code} • ${tr("{{n}} आवेदन", { n: scheme!.applications })}`}
          </p>
        </div>
        <label className="scheme-active-toggle">
          <input
            type="checkbox"
            checked={draft.active}
            onChange={(e) => setDraft({ ...draft, active: e.target.checked })}
          />
          <span>{draft.active ? tr("सक्रिय") : tr("निष्क्रिय")}</span>
        </label>
      </div>

      <div className="editor-fields">
        {creating && (
          <label className="full">
            <span>{tr("योजना कोड (A–Z, 0–9, _)")}</span>
            <input
              value={draft.code}
              placeholder="FISH_NEW_SCHEME"
              onChange={(e) =>
                setDraft({
                  ...draft,
                  code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ""),
                })
              }
            />
          </label>
        )}
        <label>
          <span>{tr("योजना नाम (हिंदी)")}</span>
          <input
            value={draft.nameHi}
            onChange={(e) => setDraft({ ...draft, nameHi: e.target.value })}
          />
        </label>
        <label>
          <span>{tr("योजना नाम (अंग्रेज़ी)")}</span>
          <input
            value={draft.nameEn}
            onChange={(e) => setDraft({ ...draft, nameEn: e.target.value })}
          />
        </label>
        <label>
          <span>{tr("विभाग")}</span>
          <select
            value={draft.departmentCode}
            onChange={(e) => setDraft({ ...draft, departmentCode: e.target.value })}
          >
            {deptOptions.map((dept) => (
              <option key={dept.code} value={dept.code}>
                {dept.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>{tr("श्रेणी")}</span>
          <select
            value={draft.category}
            onChange={(e) => setDraft({ ...draft, category: e.target.value as Draft["category"] })}
          >
            {CATEGORIES.map(([value, label]) => (
              <option key={value} value={value}>
                {tr(label)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>{tr("SLA दिन")}</span>
          <input
            type="number"
            min={1}
            max={365}
            value={draft.slaDays}
            onChange={(e) => setDraft({ ...draft, slaDays: e.target.value })}
          />
        </label>
        <label>
          <span>{tr("अनुदान %")}</span>
          <input
            type="number"
            min={0}
            max={100}
            value={draft.subsidyPercent}
            onChange={(e) => setDraft({ ...draft, subsidyPercent: e.target.value })}
          />
        </label>
        <label className="full">
          <span>{tr("अधिकतम परियोजना लागत ₹")}</span>
          <input
            type="number"
            min={0}
            placeholder={tr("वैकल्पिक (लागू न होने पर खाली छोड़ें)")}
            value={draft.maxProjectCost}
            onChange={(e) => setDraft({ ...draft, maxProjectCost: e.target.value })}
          />
        </label>
      </div>

      {formError && (
        <p className="scheme-form-error" role="alert">
          {formError}
        </p>
      )}

      <div className="scheme-editor-actions">
        {creating ? (
          <button type="button" className="secondary" disabled={busy} onClick={onCancelCreate}>
            {tr("रद्द करें")}
          </button>
        ) : (
          <button
            type="button"
            className={`scheme-delete ${confirmDelete ? "confirm" : ""}`}
            disabled={busy}
            onClick={() => void remove()}
          >
            {confirmDelete ? tr("पक्का हटाएँ?") : tr("हटाएँ")}
          </button>
        )}
        <button type="button" className="primary" disabled={busy} onClick={() => void save()}>
          {creating ? tr("योजना जोड़ें") : tr("योजना सुरक्षित करें")}
        </button>
      </div>
    </section>
  )
}
