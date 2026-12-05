import { type ChangeEvent, useRef, useState } from "react"

import { api } from "@/api/client"
import type { ApplicationDetail } from "@/api/types"
import { Icon } from "@/components/ui/Icon"
import { todayIso } from "@/features/applications/applicationStatus"
import { useTr } from "@/i18n/tr"
import { compressImageFile } from "@/lib/photoCapture"

export function ApplicationActionForm({
  action,
  detail,
  busy,
  onCancel,
  onSubmit,
}: {
  action: "info" | "sanction" | "reject" | "deliver"
  detail: ApplicationDetail
  busy: boolean
  onCancel: () => void
  onSubmit: (payload: Record<string, unknown>) => void
}) {
  const tr = useTr()
  const labels = {
    info: ["जानकारी माँगें", "अनुरोध भेजें"],
    sanction: ["आवेदन स्वीकृत करें", "स्वीकृति दर्ज करें"],
    reject: ["आवेदन अस्वीकार करें", "अस्वीकृति दर्ज करें"],
    deliver: ["डिलीवरी दर्ज करें", "डिलीवर चिह्नित करें"],
  }
  const missingDoc = detail.documents.find((d) => !d.verified)?.name
  const [message, setMessage] = useState(
    tr("कृपया {{doc}} की स्पष्ट प्रति अपलोड करें।", { doc: tr(missingDoc ?? "आवश्यक दस्तावेज़") }),
  )
  const [orderNo, setOrderNo] = useState("")
  const [date, setDate] = useState(todayIso())
  const [amount, setAmount] = useState(detail.subsidy.replace(/[^\d]/g, ""))
  const [reason, setReason] = useState("दस्तावेज़ अपूर्ण")
  const [note, setNote] = useState("आवश्यक प्रमाण उपलब्ध नहीं है।")
  const [asset, setAsset] = useState("")
  const [geo, setGeo] = useState<{ lat: number; lng: number } | null>(null)
  const [geoState, setGeoState] = useState("")
  const [photo, setPhoto] = useState("")
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoCheck, setPhotoCheck] = useState<{
    provider: string
    model: string
    legible: boolean
    matchesContext: boolean
    summary: string
  } | null>(null)
  const photoRef = useRef<HTMLInputElement>(null)
  const handleDeliveryPhoto = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    try {
      setPhoto(await compressImageFile(file))
      setPhotoCheck(null)
    } catch {
      setPhotoCheck({
        provider: "fallback",
        model: "client",
        legible: false,
        matchesContext: false,
        summary: tr("कृपया मान्य फोटो चुनें"),
      })
    }
  }
  const verifyDeliveryPhoto = async () => {
    if (!photo) return
    setPhotoBusy(true)
    try {
      setPhotoCheck(
        await api(`/applications/${encodeURIComponent(detail.id)}/verify-photo`, {
          body: { photo, asset, kind: "delivery" },
        }),
      )
    } catch (e) {
      setPhotoCheck({
        provider: "fallback",
        model: "error",
        legible: false,
        matchesContext: false,
        summary: e instanceof Error ? e.message : tr("अनुरोध विफल रहा"),
      })
    } finally {
      setPhotoBusy(false)
    }
  }
  const captureGeo = () => {
    if (!navigator.geolocation) {
      setGeoState("इस डिवाइस पर लोकेशन उपलब्ध नहीं")
      return
    }
    setGeoState("लोकेशन ली जा रही है…")
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeo({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        })
        setGeoState("")
      },
      () => setGeoState("लोकेशन अनुमति नहीं मिली"),
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }
  const payload = () =>
    action === "info"
      ? { message }
      : action === "sanction"
        ? { orderNo, date, amount }
        : action === "reject"
          ? { reason, note }
          : { date, asset, lat: geo?.lat ?? null, lng: geo?.lng ?? null }
  const valid =
    action === "info"
      ? Boolean(message.trim())
      : action === "sanction"
        ? Boolean(orderNo.trim() && date && Number(amount) > 0)
        : action === "reject"
          ? Boolean(reason)
          : Boolean(date && asset.trim())
  return (
    <section className={`drawer-section action-form ${action}`}>
      <div className="drawer-section-title">
        <h4>{tr(labels[action][0])}</h4>
        <button onClick={onCancel} aria-label={tr("बंद करें")}>
          <Icon name="close" size={14} />
        </button>
      </div>
      {action === "info" && (
        <label>
          <span>{tr("CRP के लिए संदेश")}</span>
          <textarea value={message} onChange={(event) => setMessage(event.target.value)} />
        </label>
      )}
      {action === "sanction" && (
        <div className="action-form-grid">
          <label className="text-control">
            <span>{tr("आदेश सं.")}</span>
            <input
              value={orderNo}
              placeholder="FISH/JGD/2026/284"
              onChange={(event) => setOrderNo(event.target.value)}
            />
          </label>
          <label className="text-control">
            <span>{tr("दिनांक")}</span>
            <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </label>
          <label className="text-control">
            <span>
              {tr("स्वीकृत राशि ₹ (लागत")} {detail.amount})
            </span>
            <input
              type="number"
              min={1}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </label>
        </div>
      )}
      {action === "reject" && (
        <>
          <label>
            <span>{tr("कारण")}</span>
            <select value={reason} onChange={(event) => setReason(event.target.value)}>
              <option value="दस्तावेज़ अपूर्ण">{tr("दस्तावेज़ अपूर्ण")}</option>
              <option value="पात्रता पूरी नहीं">{tr("पात्रता पूरी नहीं")}</option>
              <option value="बजट उपलब्ध नहीं">{tr("बजट उपलब्ध नहीं")}</option>
              <option value="दोहरा लाभ">{tr("दोहरा लाभ")}</option>
            </select>
          </label>
          <label>
            <span>{tr("टिप्पणी")}</span>
            <textarea value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
        </>
      )}
      {action === "deliver" && (
        <div className="action-form-grid">
          <label className="text-control">
            <span>{tr("डिलीवरी दिनांक")}</span>
            <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </label>
          <label className="text-control">
            <span>{tr("परिसंपत्ति विवरण")}</span>
            <input
              value={asset}
              placeholder={tr("5,000 फिंगरलिंग + जाल")}
              onChange={(event) => setAsset(event.target.value)}
            />
          </label>
          <button type="button" className="action-upload" onClick={captureGeo}>
            <Icon name="camera" size={15} /> {tr("Geo-tag लोकेशन")}
          </button>
          <div className="geo-proof">
            <Icon name="map" size={14} />
            {geo ? `${geo.lat}, ${geo.lng}` : tr(geoState || "लोकेशन नहीं ली गई")}
          </div>
          <input
            ref={photoRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(e) => void handleDeliveryPhoto(e)}
          />
          <button type="button" className="action-upload" onClick={() => photoRef.current?.click()}>
            <Icon name="camera" size={15} /> {photo ? tr("फोटो बदलें") : tr("डिलीवरी फोटो लें")}
          </button>
          {photo && (
            <button
              type="button"
              className="action-upload"
              disabled={photoBusy}
              onClick={() => void verifyDeliveryPhoto()}
            >
              <Icon name="check" size={15} />{" "}
              {photoBusy ? tr("जाँच हो रही है…") : tr("AI से फोटो जाँचें")}
            </button>
          )}
          {photo && (
            <div className="delivery-photo-box">
              <img src={photo} alt={tr("डिलीवरी फोटो")} />
              {photoCheck && (
                <div>
                  <span className="ai-provider-badge">
                    {photoCheck.provider === "fallback"
                      ? tr("मैनुअल जाँच")
                      : photoCheck.provider.toUpperCase()}{" "}
                    • {photoCheck.model}
                  </span>
                  <p>{photoCheck.summary}</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      <div className="action-form-buttons">
        <button className="secondary" onClick={onCancel} disabled={busy}>
          {tr("रद्द करें")}
        </button>
        <button className="primary" disabled={busy || !valid} onClick={() => onSubmit(payload())}>
          {busy ? tr("सहेजा जा रहा है…") : tr(labels[action][1])}
        </button>
      </div>
    </section>
  )
}
