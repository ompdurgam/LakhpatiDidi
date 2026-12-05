import { type ChangeEvent, useContext, useEffect, useRef, useState } from "react"

import { api } from "@/api/client"
import { SurveyDraftContext } from "@/components/ui/draft"
import { Icon } from "@/components/ui/Icon"
import { PhotoCropModal } from "@/features/survey/PhotoCropModal"
import type { IncomeEntry } from "@/features/survey/types"
import { useTr } from "@/i18n/tr"
import { lakhpatiMeterMetrics } from "@/lib/lakhpatiMeter"
import {
  captureVideoRawBlob,
  compressImageBlob,
  createPreviewUrl,
  formatPhotoTimestamp,
  isCanvasSupported,
} from "@/lib/photoCapture"
import { useSession } from "@/stores/session"

/** Income-baseline (section B) sources each livelihood section (E–K, by step index) covers. */
const SECTION_SOURCES: Record<number, string[]> = {
  4: ["फसल/खेती", "अन्य कृषि/बागवानी"],
  5: ["पशुपालन"],
  6: ["मत्स्य पालन"],
  7: ["वन उपज"],
  8: ["गैर-कृषि उद्यम"],
  9: ["पर्यटन"],
  10: ["स्थानीय मजदूरी", "प्रवासन/रोजगार"],
}

export function SurveyReview({
  sections,
  isApplicable,
  setStep,
  incomeEntries,
  photo: controlledPhoto,
  photoAt: controlledPhotoAt,
  onPhotoChange,
  onSubmit,
}: {
  sections: string[]
  isApplicable: (index: number) => boolean
  setStep: (index: number) => void
  incomeEntries: IncomeEntry[]
  photo?: string
  photoAt?: string
  onPhotoChange?: (photo: string, photoAt: string, photoBlob?: Blob) => void
  onSubmit: (consentMethod: string) => void
}) {
  const tr = useTr()
  const [open, setOpen] = useState(0)
  const [localPhoto, setLocalPhoto] = useState("")
  const [localPhotoAt, setLocalPhotoAt] = useState("")
  const [photoError, setPhotoError] = useState("")
  const [cameraOpen, setCameraOpen] = useState(false)
  const [cropTarget, setCropTarget] = useState<Blob | null>(null)
  const [rawSourceBlob, setRawSourceBlob] = useState<Blob | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const otpRefs = useRef<(HTMLInputElement | null)[]>([])
  const draft = useContext(SurveyDraftContext)
  const [mobile, setMobile] = useState(() => (draft?.["मोबाइल (10 अंक)"] ?? "").replace(/\D/g, ""))
  const [otp, setOtp] = useState(["", "", "", "", "", ""])
  const [otpSent, setOtpSent] = useState(false)
  const [maskedMobile, setMaskedMobile] = useState("")
  const [devOtp, setDevOtp] = useState("")
  const [otpBusy, setOtpBusy] = useState(false)
  const [otpVerified, setOtpVerified] = useState(false)
  const [otpError, setOtpError] = useState("")
  const [timer, setTimer] = useState(0)
  const photo = controlledPhoto ?? localPhoto
  const photoAt = controlledPhotoAt ?? localPhotoAt
  const ownedBlobUrlRef = useRef<string | null>(null)
  const savePhoto = (nextPhoto: string, blob?: Blob) => {
    const at = formatPhotoTimestamp()
    setPhotoError("")
    if (ownedBlobUrlRef.current && ownedBlobUrlRef.current !== nextPhoto) {
      URL.revokeObjectURL(ownedBlobUrlRef.current)
    }
    ownedBlobUrlRef.current = nextPhoto.startsWith("blob:") ? nextPhoto : null
    if (onPhotoChange) onPhotoChange(nextPhoto, at, blob)
    else {
      setLocalPhoto(nextPhoto)
      setLocalPhotoAt(at)
    }
  }
  useEffect(
    () => () => {
      if (ownedBlobUrlRef.current) URL.revokeObjectURL(ownedBlobUrlRef.current)
    },
    [],
  )
  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    setCameraOpen(false)
  }
  useEffect(() => {
    if (!cameraOpen || !videoRef.current || !streamRef.current) return
    videoRef.current.srcObject = streamRef.current
  }, [cameraOpen])
  useEffect(() => () => streamRef.current?.getTracks().forEach((track) => track.stop()), [])
  useEffect(() => {
    if (!otpSent || timer <= 0) return
    const id = window.setInterval(() => setTimer((v) => Math.max(0, v - 1)), 1000)
    return () => window.clearInterval(id)
  }, [otpSent, timer])
  const openCapture = async () => {
    setPhotoError("")
    const canStream =
      typeof navigator !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      !window.matchMedia?.("(pointer: coarse)")?.matches
    if (!canStream) {
      fileInputRef.current?.click()
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      })
      streamRef.current = stream
      setCameraOpen(true)
    } catch {
      fileInputRef.current?.click()
    }
  }
  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    if (!file.type.startsWith("image/")) {
      setPhotoError(tr("कृपया मान्य फोटो चुनें"))
      return
    }
    setPhotoError("")
    if (isCanvasSupported()) {
      setCropTarget(file)
      return
    }
    try {
      const blob = await compressImageBlob(file)
      savePhoto(await createPreviewUrl(blob), blob)
    } catch {
      setPhotoError(tr("कृपया मान्य फोटो चुनें"))
    }
  }
  const takeSnapshot = async () => {
    if (!videoRef.current) return
    try {
      const raw = await captureVideoRawBlob(videoRef.current)
      stopCamera()
      setCropTarget(raw)
    } catch {
      stopCamera()
      setPhotoError(tr("कृपया मान्य फोटो चुनें"))
    }
  }
  const applyCroppedPhoto = async (cropped: Blob) => {
    try {
      if (cropTarget) setRawSourceBlob(cropTarget)
      const url = await createPreviewUrl(cropped)
      savePhoto(url, cropped)
      setCropTarget(null)
    } catch {
      setCropTarget(null)
      setPhotoError(tr("कृपया मान्य फोटो चुनें"))
    }
  }
  const reopenCrop = async () => {
    if (rawSourceBlob) {
      setCropTarget(rawSourceBlob)
      return
    }
    if (!photo) return
    try {
      const res = await fetch(photo)
      const blob = await res.blob()
      setCropTarget(blob)
    } catch {
      setPhotoError(tr("कृपया मान्य फोटो चुनें"))
    }
  }
  const user = useSession((s) => s.user)
  const today = new Date().toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  })
  const [declaration, setDeclaration] = useState(false)
  const net = incomeEntries.reduce((sum, entry) => sum + entry.gross - entry.cost, 0)
  const applicableSections = sections
    .map((name, index) => ({ name, index }))
    .filter((item) => item.index < 11 && isApplicable(item.index))
  // A livelihood section filled in (E–K) whose income baseline (section B) is still ₹0.
  const baseline = (names: string[]) =>
    incomeEntries
      .filter((e) => names.includes(e.name))
      .reduce((sum, e) => sum + e.gross - e.cost, 0)
  const warnings = Object.entries(SECTION_SOURCES)
    .filter(([index, names]) => isApplicable(Number(index)) && baseline(names) <= 0)
    .map(([index]) => ({ index: Number(index), section: sections[Number(index)] }))
  const activeSources = incomeEntries.filter((e) => e.gross - e.cost > 0).length
  const meter = lakhpatiMeterMetrics(net)
  const updateMobile = (value: string) => {
    const clean = value.replace(/\D/g, "").slice(0, 10)
    setMobile(clean)
    if (draft) draft["मोबाइल (10 अंक)"] = clean
    setOtpSent(false)
    setOtpVerified(false)
    setOtp(["", "", "", "", "", ""])
    setDevOtp("")
    setOtpError("")
  }
  const sendConsentOtp = async () => {
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      setOtpError(tr("10 अंकों का मान्य मोबाइल नंबर दर्ज करें"))
      return
    }
    setOtpBusy(true)
    setOtpError("")
    try {
      const res = await api<{ maskedMobile: string; devOtp?: string }>("/surveys/consent/otp", {
        body: { mobile },
      })
      setMaskedMobile(res.maskedMobile)
      setDevOtp(res.devOtp ?? "")
      setOtp(["", "", "", "", "", ""])
      setOtpVerified(false)
      setOtpSent(true)
      setTimer(30)
      window.setTimeout(() => otpRefs.current[0]?.focus(), 50)
    } catch (e) {
      setOtpError((e as Error).message)
    } finally {
      setOtpBusy(false)
    }
  }
  const verifyConsentOtp = async (digits: string[]) => {
    if (!digits.every(Boolean) || otpBusy) return
    setOtpBusy(true)
    setOtpError("")
    try {
      await api<{ verified: boolean }>("/surveys/consent/verify", {
        body: { mobile, otp: digits.join("") },
      })
      setOtpVerified(true)
    } catch (e) {
      setOtpVerified(false)
      setOtpError((e as Error).message)
      setOtp(["", "", "", "", "", ""])
      window.setTimeout(() => otpRefs.current[0]?.focus(), 50)
    } finally {
      setOtpBusy(false)
    }
  }
  const updateOtp = (index: number, value: string) => {
    const clean = value.replace(/\D/g, "").slice(-1)
    const next = otp.map((digit, digitIndex) => (digitIndex === index ? clean : digit))
    setOtp(next)
    setOtpError("")
    setOtpVerified(false)
    if (clean && index < 5) otpRefs.current[index + 1]?.focus()
    if (otpSent && next.every(Boolean)) void verifyConsentOtp(next)
  }
  const otpKeyDown = (index: number, key: string) => {
    if (key === "Backspace" && !otp[index] && index > 0) {
      setOtp(otp.map((digit, i) => (i === index - 1 ? "" : digit)))
      setOtpError("")
      otpRefs.current[index - 1]?.focus()
    } else if (key === "ArrowLeft") otpRefs.current[index - 1]?.focus()
    else if (key === "ArrowRight") otpRefs.current[index + 1]?.focus()
  }
  const pasteOtp = (text: string) => {
    const digits = text.replace(/\D/g, "").slice(0, 6)
    if (!digits) return
    const next = ["", "", "", "", "", ""].map((_, i) => digits[i] ?? "")
    setOtp(next)
    setOtpError("")
    otpRefs.current[Math.min(digits.length, 5)]?.focus()
    if (otpSent && next.every(Boolean)) void verifyConsentOtp(next)
  }
  return (
    <div className="review-upgraded">
      <div className="review-intro">
        <span>
          <Icon name="file" size={19} />
        </span>
        <div>
          <strong>{tr("जमा करने से पहले जाँचें")}</strong>
          <p>{tr("अधूरे उत्तर और आय अंतर ठीक करें।")}</p>
        </div>
      </div>
      <div className="review-accordion">
        {applicableSections.map(({ name, index }) => {
          return (
            <section key={name} className={open === index ? "open" : ""}>
              <button
                className="review-accordion-head"
                onClick={() => setOpen(open === index ? -1 : index)}
              >
                <span className="complete">{index + 1}</span>
                <strong>{name}</strong>
                <em />
                <b>{open === index ? "−" : "+"}</b>
              </button>
              {open === index && (
                <div className="review-accordion-body">
                  <p>{tr("इस खंड के उत्तर बदलने के लिए संपादित करें।")}</p>
                  <button onClick={() => setStep(index)}>
                    {tr("संपादित करें")} <Icon name="arrow" size={13} />
                  </button>
                </div>
              )}
            </section>
          )
        })}
      </div>
      <section className="review-warnings">
        <h4>
          {tr("आय मिलान चेतावनी")} <span>{warnings.length}</span>
        </h4>
        {warnings.length === 0 && <p className="empty-note">{tr("कोई आय अंतर नहीं")}</p>}
        {warnings.map((item) => (
          <div key={item.index}>
            <Icon name="alert" size={14} />
            <p>
              <strong>{item.section}</strong>
              <span>{tr("आजीविका चुनी गई पर खंड B में आय ₹0")}</span>
            </p>
            <button onClick={() => setStep(1)}>{tr("संपादित करें")}</button>
          </div>
        ))}
      </section>
      <div className={`review-meter${meter.reached ? " lakhpati" : ""}`}>
        <div>
          <span>{tr("अंतिम लखपति मीटर")}</span>
          <strong>
            ₹{net.toLocaleString("en-IN")}
            {meter.extra > 0 ? ` (+₹${meter.extra.toLocaleString("en-IN")})` : " / ₹1,00,000"}
          </strong>
        </div>
        <div className={`meter-scale${meter.reached ? " lakhpati" : ""}`}>
          <i style={{ width: `${meter.fillPct}%` }} />
          <b className="lakhpati-mark" style={{ left: `${meter.markPct}%` }}>
            <small>₹1L</small>
          </b>
        </div>
        <p>
          {meter.extra > 0
            ? tr("सक्रिय आय स्रोत: {{n}} • ₹1L से +₹{{amount}} अधिक", {
                n: activeSources,
                amount: meter.extra.toLocaleString("en-IN"),
              })
            : tr("सक्रिय आय स्रोत: {{n}} • लक्ष्य तक ₹{{amount}} बाकी", {
                n: activeSources,
                amount: Math.max(0, 100000 - net).toLocaleString("en-IN"),
              })}
        </p>
      </div>
      <section className="consent-panel">
        <h4>{tr("दीदी की पहचान और सहमति")}</h4>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          data-testid="didi-photo-input"
          aria-label={tr("दीदी फोटो कैप्चर करें")}
          onChange={handleFile}
        />
        <div className="photo-capture-row">
          <button
            type="button"
            className={`photo-capture ${photo ? "captured" : ""}`}
            onClick={() => void openCapture()}
          >
            {photo ? (
              <>
                <img className="didi-photo-thumb" src={photo} alt={tr("दीदी फोटो")} />
                <div>
                  <strong>{tr("फोटो कैप्चर हुआ")}</strong>
                  <small>
                    {photoAt} • {tr("पुनः लें")}
                  </small>
                </div>
                <Icon name="check" size={18} />
              </>
            ) : (
              <>
                <span>
                  <Icon name="plus" size={18} />
                </span>
                <div>
                  <strong>{tr("दीदी फोटो कैप्चर करें")}</strong>
                  <small>{tr("कैमरा खोलने के लिए टैप करें")}</small>
                </div>
                <Icon name="chevron" size={16} />
              </>
            )}
          </button>
          {photo && isCanvasSupported() && (
            <button type="button" className="photo-recrop-btn" onClick={() => void reopenCrop()}>
              {tr("क्रॉप करें")}
            </button>
          )}
        </div>
        {cropTarget && (
          <PhotoCropModal
            sourceBlob={cropTarget}
            onSave={(cropped) => void applyCroppedPhoto(cropped)}
            onCancel={() => setCropTarget(null)}
            onError={() => {
              setCropTarget(null)
              setPhotoError(tr("कृपया मान्य फोटो चुनें"))
            }}
          />
        )}
        {cameraOpen && (
          <div className="camera-preview">
            <video ref={videoRef} autoPlay playsInline muted />
            <div className="camera-actions">
              <button type="button" className="primary" onClick={() => void takeSnapshot()}>
                {tr("फोटो लें")}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  stopCamera()
                  fileInputRef.current?.click()
                }}
              >
                {tr("फाइल चुनें")}
              </button>
              <button type="button" className="secondary" onClick={stopCamera}>
                {tr("रद्द करें")}
              </button>
            </div>
          </div>
        )}
        {photoError && (
          <p className="form-error" role="alert">
            {photoError}
          </p>
        )}
        <div className="consent-method">
          <span>{tr("OTP से सहमति")}</span>
          {otpVerified && (
            <span className="status green">
              <Icon name="check" size={13} /> {tr("OTP सत्यापित")}
            </span>
          )}
        </div>
        <div className="consent-otp-row">
          <input
            type="tel"
            inputMode="numeric"
            maxLength={10}
            value={mobile}
            disabled={otpBusy}
            placeholder={tr("10 अंकों का मोबाइल")}
            aria-label={tr("मोबाइल (10 अंक)")}
            onChange={(event) => updateMobile(event.target.value)}
          />
          <button
            type="button"
            disabled={otpBusy || (otpSent && timer > 0)}
            onClick={() => void sendConsentOtp()}
          >
            {otpSent
              ? timer > 0
                ? tr("{{n}} सेकंड में पुनः भेजें", { n: timer })
                : tr("OTP दोबारा भेजें")
              : tr("OTP भेजें")}
          </button>
        </div>
        {otpSent && (
          <>
            <p className="otp-note">
              {tr("{{mobile}} पर भेजा गया 6-अंकीय OTP दर्ज करें", { mobile: maskedMobile })}
            </p>
            <div className="otp-boxes">
              {otp.map((digit, index) => (
                <input
                  key={index}
                  ref={(el) => {
                    otpRefs.current[index] = el
                  }}
                  inputMode="numeric"
                  maxLength={1}
                  value={digit}
                  disabled={otpBusy || otpVerified}
                  aria-label={tr("OTP अंक {{n}}", { n: index + 1 })}
                  onChange={(event) => updateOtp(index, event.target.value)}
                  onKeyDown={(event) => otpKeyDown(index, event.key)}
                  onPaste={(event) => {
                    event.preventDefault()
                    pasteOtp(event.clipboardData.getData("text"))
                  }}
                  onFocus={(event) => event.target.select()}
                />
              ))}
            </div>
            {devOtp && (
              <small className="consent-dev-otp">
                {tr("डेमो OTP:")} <b>{devOtp}</b>
              </small>
            )}
          </>
        )}
        {otpError && (
          <p className="form-error" role="alert">
            {otpError}
          </p>
        )}
      </section>
      <label className="surveyor-declaration">
        <input
          type="checkbox"
          checked={declaration}
          onChange={(event) => setDeclaration(event.target.checked)}
        />
        <span>
          {tr("मैं घोषणा करता/करती हूँ कि यह जानकारी परिवार के समक्ष सत्यापित की गई है।")}
          <small>
            {tr(user?.name ?? "")} • {tr(user?.designation ?? "")} • {today}
          </small>
        </span>
      </label>
      <button
        className="submit-survey-final"
        disabled={!declaration || !photo || !otpVerified}
        onClick={() => {
          // The consent record goes with the answers.
          if (draft) {
            draft["दीदी फोटो"] = photoAt
            draft["सहमति"] = "OTP"
            draft["सर्वेयर घोषणा"] = "हाँ"
          }
          onSubmit("OTP")
        }}
      >
        <Icon name="check" size={17} /> {tr("सर्वे जमा करें")}
      </button>
    </div>
  )
}
