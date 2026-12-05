import { useEffect, useRef, useState } from "react"
import { useParams } from "react-router"

import { api, ApiError, uploadBinary } from "@/api/client"
import { useRefreshData } from "@/api/hooks"
import { SurveyDraftContext } from "@/components/ui/draft"
import { Icon } from "@/components/ui/Icon"
import {
  clearDraft,
  loadDraft,
  type LocalDraft,
  queueSurvey,
  saveDraft,
} from "@/features/survey/offlineSurvey"
import { IdentificationForm } from "@/features/survey/sections/IdentificationForm"
import { IncomeBaselineForm } from "@/features/survey/sections/IncomeBaselineForm"
import { LivelihoodSection } from "@/features/survey/sections/livelihood/LivelihoodSection"
import { LoansForm } from "@/features/survey/sections/LoansForm"
import { SchemeSaturationForm } from "@/features/survey/sections/schemes/SchemeSaturationForm"
import {
  prefillDraft,
  type SurveyHousehold,
  useRefreshSurveyList,
  useSurveyHousehold,
} from "@/features/survey/surveyHouseholds"
import { SurveyReview } from "@/features/survey/SurveyReview"
import { SurveySuccess } from "@/features/survey/SurveySuccess"
import type { IncomeEntry, SurveyResult } from "@/features/survey/types"
import { useTr } from "@/i18n/tr"
import { createPreviewUrl } from "@/lib/photoCapture"

type SurveyFormProps = {
  step: number
  setStep: (step: number) => void
  sections: string[]
  selectedLivelihoods: string[]
  setSelectedLivelihoods: (items: string[]) => void
  onNotify: (message: string) => void
  onSeeRecommendations: () => void
  onNextFamily: () => void
}

/** /field/survey/:householdId opens a Didi on record prefilled; /field/survey a new one. */
export function SurveyForm(props: SurveyFormProps) {
  const tr = useTr()
  const { householdId } = useParams()
  const household = useSurveyHousehold(householdId)
  const [resetCount, setResetCount] = useState(0)
  const [draftState, setDraftState] = useState<{
    key: string
    ready: boolean
    draft: LocalDraft | null
  }>({ key: householdId ?? "new", ready: false, draft: null })
  useEffect(() => {
    let active = true
    const key = householdId ?? "new"
    void loadDraft(householdId)
      .then((draft) => {
        if (active) setDraftState({ key, ready: true, draft })
      })
      .catch(() => {
        if (active) setDraftState({ key, ready: true, draft: null })
      })
    return () => {
      active = false
    }
  }, [householdId])
  const draftReady = draftState.ready && draftState.key === (householdId ?? "new")
  if ((householdId && !household.data) || !draftReady)
    return (
      <div className="phone-content survey-form">
        <p className="home-empty" role={household.isError ? "alert" : undefined}>
          {household.isError
            ? (household.error as Error).message
            : tr("दीदी का रिकॉर्ड लोड हो रहा है…")}
        </p>
      </div>
    )
  const resetDraft = () => {
    void clearDraft(householdId).then(() => {
      props.setStep(0)
      setDraftState({ key: householdId ?? "new", ready: true, draft: null })
      setResetCount((n) => n + 1)
    })
  }
  return (
    <SurveyFormBody
      key={`${householdId ?? "new"}-${resetCount}`}
      {...props}
      household={household.data}
      local={draftState.draft}
      onReset={resetDraft}
    />
  )
}

function SurveyFormBody({
  household,
  local,
  onReset,
  step,
  setStep,
  sections,
  selectedLivelihoods,
  setSelectedLivelihoods,
  onNotify,
  onSeeRecommendations,
  onNextFamily,
}: SurveyFormProps & {
  household?: SurveyHousehold
  local: LocalDraft | null
  onReset: () => void
}) {
  const tr = useTr()
  const [submitted, setSubmitted] = useState<SurveyResult | null>(null)
  const [queued, setQueued] = useState(false)
  const [submitError, setSubmitError] = useState("")
  // Every TextControl / SelectControl in the form writes its value here (keyed by label).
  // A Didi on record starts from her details (name, place, SHG…), then any saved draft.
  const [draft] = useState<Record<string, string>>(() => ({
    ...(household ? prefillDraft(household) : {}),
    ...(local?.responses ?? {}),
  }))
  const [photo, setPhoto] = useState<string>(() => local?.photo ?? household?.photo ?? "")
  const [photoBlob, setPhotoBlob] = useState<Blob | undefined>(() => local?.photoBlob)
  const [photoAt, setPhotoAt] = useState<string>(
    () => local?.photoAt ?? (household?.photo ? tr("पहले से सहेजा गया") : ""),
  )
  useEffect(() => {
    if (!local?.photoBlob || local.photo) return
    let cancelled = false
    let generated = ""
    void createPreviewUrl(local.photoBlob).then((url) => {
      if (cancelled) {
        if (url.startsWith("blob:")) URL.revokeObjectURL(url)
        return
      }
      generated = url
      setPhoto(url)
    })
    return () => {
      cancelled = true
      if (generated.startsWith("blob:")) URL.revokeObjectURL(generated)
    }
  }, [local])
  const refreshData = useRefreshData()
  const refreshList = useRefreshSurveyList()
  const submitSurvey = async (consentMethod: string) => {
    setSubmitError("")
    const existingKey = photo.startsWith("/api/media/")
      ? photo.slice("/api/media/".length)
      : undefined
    const baseBody = {
      householdCode: household?.code,
      responses: draft,
      incomeEntries,
      sections: sections.map((name) => name.trim().charAt(0)),
      consentMethod,
      ...(existingKey ? { photoKey: existingKey } : {}),
      ...(!photoBlob && photo.startsWith("data:image/") ? { photo } : {}),
    }
    const queueOffline = async (body: unknown, blob?: Blob) => {
      try {
        await queueSurvey(draft["SHG सदस्य का नाम"] || household?.name || "", body, blob)
        await clearDraft(household?.code)
        setQueued(true)
        onNotify(tr("इंटरनेट नहीं — सर्वे फोन में सुरक्षित, नेटवर्क आते ही अपने आप भेजा जाएगा"))
      } catch {
        setSubmitError(tr("फोन स्टोरेज भरा है — कृपया इंटरनेट से जुड़कर पुनः प्रयास करें"))
      }
    }

    let uploadedPhotoKey: string | undefined
    if (photoBlob) {
      try {
        const res = await uploadBinary<{ photoKey: string }>("/surveys/photos", photoBlob)
        uploadedPhotoKey = res.photoKey
      } catch (e) {
        if (e instanceof ApiError && e.status === 0) {
          await queueOffline(baseBody, photoBlob)
          return
        }
        setSubmitError((e as Error).message)
        onNotify((e as Error).message)
        return
      }
    }

    const body = uploadedPhotoKey ? { ...baseBody, photoKey: uploadedPhotoKey } : baseBody
    try {
      const result = await api<SurveyResult>("/surveys", { body })
      await clearDraft(household?.code)
      setSubmitted(result)
      onNotify(
        result.created
          ? tr("सर्वे जमा • नया परिवार {{code}}", { code: result.hhCode })
          : tr("सर्वे जमा • {{code}} अपडेट हुआ", { code: result.hhCode }),
      )
      void refreshData()
      void refreshList()
    } catch (e) {
      // No network: keep it in IndexedDB outbox; if photo already uploaded, only JSON is queued.
      if (e instanceof ApiError && e.status === 0) {
        await queueOffline(body)
        return
      }
      setSubmitError((e as Error).message)
      onNotify((e as Error).message)
    }
  }
  const [incomeEntries, setIncomeEntries] = useState<IncomeEntry[]>(
    () =>
      local?.incomeEntries ?? [
        { name: "फसल/खेती", months: [], gross: 0, cost: 0 },
        { name: "अन्य कृषि/बागवानी", months: [], gross: 0, cost: 0 },
        { name: "पशुपालन", months: [], gross: 0, cost: 0 },
        { name: "मत्स्य पालन", months: [], gross: 0, cost: 0 },
        { name: "वन उपज", months: [], gross: 0, cost: 0 },
        { name: "गैर-कृषि उद्यम", months: [], gross: 0, cost: 0 },
        { name: "पर्यटन", months: [], gross: 0, cost: 0 },
        { name: "स्थानीय मजदूरी", months: [], gross: 0, cost: 0 },
        { name: "प्रवासन/रोजगार", months: [], gross: 0, cost: 0 },
        { name: "अन्य", months: [], gross: 0, cost: 0 },
      ],
  )

  // Reopening an unfinished survey returns to where the CRP stopped.
  useEffect(() => {
    if (!local) return
    setStep(local.step)
    setSelectedLivelihoods(local.livelihoods)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the form opens
  }, [])
  // Save the survey on the phone every few seconds only when the draft actually changed.
  const latest = useRef({ incomeEntries, step, selectedLivelihoods, photo, photoBlob, photoAt })
  latest.current = { incomeEntries, step, selectedLivelihoods, photo, photoBlob, photoAt }
  const lastSavedDigest = useRef("")
  const done = Boolean(submitted) || queued
  useEffect(() => {
    if (done) return
    const save = (force = false) => {
      const cur = latest.current
      const digest = JSON.stringify({
        r: draft,
        i: cur.incomeEntries,
        s: cur.step,
        l: cur.selectedLivelihoods,
        p: cur.photo,
        pb: cur.photoBlob ? `${cur.photoBlob.size}:${cur.photoBlob.type}` : "",
        pa: cur.photoAt,
      })
      if (!force && digest === lastSavedDigest.current) return
      lastSavedDigest.current = digest
      void saveDraft(household?.code, {
        responses: draft,
        incomeEntries: cur.incomeEntries,
        step: cur.step,
        livelihoods: cur.selectedLivelihoods,
        photo: cur.photo || undefined,
        photoBlob: cur.photoBlob,
        photoAt: cur.photoAt || undefined,
        savedAt: new Date().toISOString(),
      }).catch(() => undefined)
    }
    const timer = window.setInterval(() => save(false), 3000)
    return () => {
      window.clearInterval(timer)
      save(false)
    }
  }, [done, draft, household?.code])
  const conditionalCodes = ["E", "F", "G", "H", "I", "J", "K"]
  const isApplicable = (index: number) =>
    index < 4 || index === 11 || selectedLivelihoods.includes(conditionalCodes[index - 4])
  // A new section opens at its first field: reset the form's own scroll (phone frame)
  // and bring the form's top into view (when the page itself scrolls).
  const formTop = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = formTop.current
    if (!el) return
    el.scrollTop = 0
    if (el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" })
  }, [step])
  const nextStep = () => {
    for (let index = step + 1; index < sections.length; index += 1) {
      if (isApplicable(index)) {
        setStep(index)
        return
      }
    }
  }
  const previousStep = () => {
    for (let index = step - 1; index >= 0; index -= 1) {
      if (isApplicable(index)) {
        setStep(index)
        return
      }
    }
  }
  const heading =
    step === 0
      ? tr("A. पहचान और परिवार")
      : step === 1
        ? tr("B. आय बेसलाइन")
        : step === 2
          ? tr("C. ऋण और वित्तीय जोखिम")
          : step === 3
            ? tr("D. योजना संतृप्ति")
            : step === 11
              ? tr("समीक्षा और सहमति")
              : sections[step]
  if (queued)
    return (
      <div className="phone-content survey-form">
        <div className="survey-queued">
          <Icon name="clock" size={28} />
          <h3>{tr("सर्वे फोन में सुरक्षित")}</h3>
          <p>{tr("अभी इंटरनेट नहीं है। नेटवर्क मिलते ही यह सर्वे अपने आप भेज दिया जाएगा।")}</p>
          <button className="primary" onClick={onNextFamily}>
            {tr("अगली दीदी")}
          </button>
        </div>
      </div>
    )
  if (submitted)
    return (
      <SurveySuccess
        result={submitted}
        onSeeRecommendations={onSeeRecommendations}
        onNextFamily={onNextFamily}
      />
    )
  return (
    <SurveyDraftContext.Provider value={draft}>
      <div className="phone-content survey-form" ref={formTop}>
        <div className="form-top">
          <button type="button" aria-label={tr("पिछला")} onClick={previousStep}>
            ‹
          </button>
          <div>
            <strong>{tr("परिवार सर्वे")}</strong>
            <span>
              {household ? `${household.name} • ${household.code}` : tr("ड्राफ्ट स्वतः सुरक्षित")}
            </span>
          </div>
          <b>
            {step + 1}/{sections.length}
          </b>
        </div>
        {local && (
          <div className="draft-restored" role="status">
            <Icon name="check" size={14} />
            <span>
              {tr("फोन में सहेजा अधूरा सर्वे खोला गया • {{at}}", {
                at: new Date(local.savedAt).toLocaleString("en-IN", {
                  dateStyle: "medium",
                  timeStyle: "short",
                }),
              })}
            </span>
            <button type="button" className="text-button" onClick={onReset}>
              {tr("नया शुरू करें")}
            </button>
          </div>
        )}
        <div className="mini-stepper">
          {sections.map((section, index) => (
            <button
              key={section}
              className={`${index <= step && isApplicable(index) ? "done" : ""} ${
                !isApplicable(index) ? "not-applicable" : ""
              }`}
              onClick={() => isApplicable(index) && setStep(index)}
            >
              <i>{index < step ? "✓" : index + 1}</i>
              <span>{section}</span>
              {!isApplicable(index) && <small>{tr("लागू नहीं")}</small>}
            </button>
          ))}
        </div>
        <h3>{heading}</h3>
        {step === 0 ? (
          <IdentificationForm
            household={household}
            selectedLivelihoods={selectedLivelihoods}
            setSelectedLivelihoods={setSelectedLivelihoods}
            onNotify={onNotify}
          />
        ) : step === 1 ? (
          <IncomeBaselineForm entries={incomeEntries} setEntries={setIncomeEntries} />
        ) : step === 2 ? (
          <LoansForm />
        ) : step === 3 ? (
          <SchemeSaturationForm />
        ) : step >= 4 && step <= 10 ? (
          <LivelihoodSection step={step} baselineEntries={incomeEntries} />
        ) : (
          <SurveyReview
            sections={sections}
            isApplicable={isApplicable}
            setStep={setStep}
            incomeEntries={incomeEntries}
            photo={photo}
            photoAt={photoAt}
            onPhotoChange={(nextPhoto, nextAt, nextBlob) => {
              setPhoto(nextPhoto)
              setPhotoAt(nextAt)
              if (nextBlob !== undefined) setPhotoBlob(nextBlob)
            }}
            onSubmit={submitSurvey}
          />
        )}
        {submitError && (
          <p className="form-error" role="alert">
            {submitError}
          </p>
        )}
        {step < 11 && (
          <div className="mobile-form-actions">
            <button className="secondary" onClick={() => onNotify(tr("ड्राफ्ट सुरक्षित किया गया"))}>
              {tr("ड्राफ्ट")}
            </button>
            <button className="primary" onClick={nextStep}>
              {tr("सहेजें और आगे")} <Icon name="arrow" size={16} />
            </button>
          </div>
        )}
      </div>
    </SurveyDraftContext.Provider>
  )
}
