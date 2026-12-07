// Scanner de QR code plein écran (caméra arrière du téléphone)
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../ui/Icon";
import { parsePairing, type Pairing } from "../lib/pairing";

declare global {
  // API native de Chrome / WebView Android (pas dans les types TS)
  // eslint-disable-next-line no-var
  var BarcodeDetector: any;
}

export function QrScanner({ onResult, onClose }: { onResult: (p: Pairing) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  const [hint, setHint] = useState("");

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stop = false;
    let raf = 0;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (e: any) {
        setError(
          e?.name === "NotAllowedError"
            ? "Carnet n'a pas accès à la caméra. Autorise-la dans Paramètres Android › Applications › Carnet › Autorisations."
            : "Impossible d'ouvrir la caméra."
        );
        return;
      }
      if (stop) return stream.getTracks().forEach((t) => t.stop());
      const v = video.current!;
      v.srcObject = stream;
      await v.play().catch(() => {});

      let detector: any = null;
      try {
        if ("BarcodeDetector" in window && (await BarcodeDetector.getSupportedFormats()).includes("qr_code")) detector = new BarcodeDetector({ formats: ["qr_code"] });
      } catch {}
      const jsQR = detector ? null : (await import("jsqr")).default;

      let busy = false;
      const loop = async () => {
        if (stop) return;
        raf = requestAnimationFrame(loop);
        if (busy || v.readyState < 2) return;
        busy = true;
        try {
          let text: string | null = null;
          if (detector) {
            const codes = await detector.detect(v);
            text = codes[0]?.rawValue ?? null;
          } else if (jsQR) {
            const w = 640;
            const h = Math.round((v.videoHeight / v.videoWidth) * w) || 480;
            canvas.width = w;
            canvas.height = h;
            ctx.drawImage(v, 0, 0, w, h);
            text = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" })?.data ?? null;
          }
          if (text) {
            const p = parsePairing(text);
            if (p) {
              stop = true;
              navigator.vibrate?.(60);
              onResult(p);
              return;
            }
            setHint("Ce QR code n'est pas celui de Carnet.");
          }
        } catch {}
        busy = false;
      };
      loop();
    })();

    return () => {
      stop = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return createPortal(
    <div className="qr-scanner">
      <video ref={video} playsInline muted />
      <div className="qr-frame" />
      <div className="qr-top">
        <button className="qr-close" onClick={onClose} aria-label="Fermer">
          <Icon name="close" size={22} />
        </button>
      </div>
      <div className="qr-bottom">
        {error ? (
          <p className="qr-error">{error}</p>
        ) : (
          <>
            <b>Scanne le QR code affiché sur ton PC</b>
            <span>PC : Carnet › Paramètres & synchro (ou clic droit sur l'icône Carnet › QR code)</span>
            {hint && <span className="qr-hint">{hint}</span>}
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
