import React, { useEffect, useRef, useState } from "react";
import { Eraser, PenTool, ShieldCheck } from "lucide-react";
import { documentsApi } from "../../api/services";
import type { DocumentRecord, EnrollmentTerms } from "../../types/api";
import { ApiError } from "../../api/client";
import { ErrorAlert, btnPrimary, btnSecondary, inputCls, labelCls } from "../ui/FormControls";
import { Modal } from "../ui/Modal";
import { formatINR } from "../../utils/format";

interface SignaturePadModalProps {
  open: boolean;
  enrollmentId: number | null;
  isStaffKiosk: boolean;
  defaultSignerName?: string;
  onClose: () => void;
  onSigned: (doc: DocumentRecord) => void;
}

export function SignaturePadModal({
  open,
  enrollmentId,
  isStaffKiosk,
  defaultSignerName = "",
  onClose,
  onSigned,
}: SignaturePadModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);

  const [terms, setTerms] = useState<EnrollmentTerms | null>(null);
  const [loadingTerms, setLoadingTerms] = useState(false);
  const [signerName, setSignerName] = useState(defaultSignerName);
  const [accepted, setAccepted] = useState(false);
  const [hasStroke, setHasStroke] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !enrollmentId) return;
    let cancelled = false;
    setError(null);
    setAccepted(false);
    setHasStroke(false);
    setPreviewUrl(null);
    setSignerName(defaultSignerName);
    setLoadingTerms(true);
    documentsApi
      .enrollmentTerms(enrollmentId)
      .then((res) => {
        if (cancelled) return;
        setTerms(res);
        if (!defaultSignerName && res.student_name) {
          setSignerName(res.student_name);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : "Failed to load enrolment terms");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingTerms(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, enrollmentId, defaultSignerName]);

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
    setPreviewUrl(null);
  };

  useEffect(() => {
    if (open && !loadingTerms) {
      const timer = window.setTimeout(clearCanvas, 30);
      return () => window.clearTimeout(timer);
    }
  }, [open, loadingTerms]);

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getCoords(e);
    lastPtRef.current = pt;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#141413";
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
    setHasStroke(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPtRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const pt = getCoords(e);
    ctx.strokeStyle = "#141413";
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPtRef.current = pt;
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPtRef.current = null;
    if (canvasRef.current && hasStroke) {
      setPreviewUrl(canvasRef.current.toDataURL("image/png"));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enrollmentId || !terms) return;
    setError(null);
    if (!signerName.trim()) {
      setError("Please enter the learner's full name.");
      return;
    }
    if (!accepted) {
      setError("You must explicitly accept the enrolment terms before signing.");
      return;
    }
    if (!hasStroke || !canvasRef.current) {
      setError("Please draw your signature inside the signature box.");
      return;
    }
    const dataUrl = canvasRef.current.toDataURL("image/png");
    setSubmitting(true);
    try {
      const doc = await documentsApi.esign(enrollmentId, {
        signer_name: signerName.trim(),
        accepted_terms: true,
        terms_version: terms.terms_version,
        signature_channel: isStaffKiosk ? "in_person_kiosk" : "student_portal",
        signature_data_url: dataUrl,
      });
      onSigned(doc);
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to save signature"
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        isStaffKiosk
          ? "In-Person Kiosk Learner E-Signature"
          : "Sign Enrolment Form"
      }
      subtitle={
        terms
          ? `${terms.enrollment_number} — ${terms.course_name} (${formatINR(terms.total_price)})`
          : "Review enrolment terms and draw signature"
      }
      maxWidth="max-w-2xl"
    >
      <ErrorAlert message={error} />

      {loadingTerms ? (
        <div className="py-10 text-center text-[13.5px] text-[#6B6A65]">
          Loading enrolment agreement…
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {terms?.already_signed && (
            <div className="rounded-[6px] border border-[#DCE6DF] bg-[#F5F9F6] px-3.5 py-2.5 text-[12.5px] text-[#1F5D3A] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                Previously signed by <strong>{terms.signer_name}</strong>.
                Submitting again records an updated signed copy with audit history.
              </span>
            </div>
          )}

          <div>
            <div className="flex flex-wrap items-center justify-between gap-1 mb-1.5">
              <span className={labelCls + " !mb-0"}>
                Enrolment Terms ({terms?.terms_version || "FG-ENR-TERMS"})
              </span>
              <span className="text-[11px] text-[#8A8984]">
                Electronic acceptance record (non-DSC)
              </span>
            </div>
            <pre className="whitespace-pre-wrap font-sans text-[12.5px] leading-relaxed text-[#444340] bg-[#FAFAFA] border border-[#E2E1DC] rounded-[6px] p-3.5 max-h-40 overflow-y-auto">
              {terms?.terms_text || "Loading terms..."}
            </pre>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div>
              <label className={labelCls}>Learner / Signer Full Name *</label>
              <input
                className={inputCls}
                value={signerName}
                onChange={(e) => setSignerName(e.target.value)}
                required
                minLength={2}
                placeholder="Enter learner full legal name"
              />
            </div>
            <div className="flex items-end pb-1">
              <label className="flex items-start gap-2.5 text-[13px] text-[#141413] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={accepted}
                  onChange={(e) => setAccepted(e.target.checked)}
                  className="mt-0.5 rounded border-[#C7C6C0]"
                />
                <span>
                  {isStaffKiosk
                    ? "Learner has read and accepts these terms on the kiosk device."
                    : "I have read and agree to the FirstGear enrolment terms."}
                </span>
              </label>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className={labelCls + " !mb-0 flex items-center gap-1.5"}>
                <PenTool className="w-3.5 h-3.5" /> Draw Signature (Mouse or Touch) *
              </span>
              <button
                type="button"
                onClick={clearCanvas}
                className="inline-flex items-center gap-1 text-[12px] font-medium text-[#575652] hover:text-[#141413] cursor-pointer"
              >
                <Eraser className="w-3.5 h-3.5" /> Clear Pad
              </button>
            </div>
            <div className="rounded-[6px] border border-[#D9D8D3] bg-white overflow-hidden">
              <canvas
                ref={canvasRef}
                width={560}
                height={150}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                style={{ touchAction: "none" }}
                className="w-full h-[150px] block cursor-crosshair bg-white"
              />
            </div>
            <p className="text-[11.5px] text-[#8A8984] mt-1">
              Stored securely as a timestamped PNG with SHA-256 integrity hash
              ({isStaffKiosk ? "Reception In-Person Kiosk" : "Student Portal"} channel).
            </p>
          </div>

          {previewUrl && (
            <div className="flex items-center justify-between rounded-[6px] border border-[#E6E5E2] bg-[#FAFAFA] px-3 py-2">
              <span className="text-[12px] text-[#575652]">
                Captured Signature Preview
              </span>
              <img
                src={previewUrl}
                alt="Signature preview"
                className="h-10 border border-[#E2E1DC] bg-white rounded px-2"
              />
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E6E5E2]">
            <button type="button" onClick={onClose} className={btnSecondary}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !accepted || !hasStroke || !signerName.trim()}
              className={btnPrimary}
            >
              {submitting ? "Saving Signature…" : "Submit Signed Form"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
