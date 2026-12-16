"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { Alert, Button, buttonClass } from "@/components/ui";
import { resolveQrAction } from "./actions";

type Status = "starting" | "scanning" | "found" | "denied" | "no-camera" | "failed";

const FAILURES: Partial<Record<Status, string>> = {
  denied:
    "الكاميرا مقفولة للموقع ده. افتح إعدادات الموقع من المتصفح (العلامة اللي جنب العنوان)، واسمح بالكاميرا، وبعدها اضغط «المحاولة مرة أخرى».",
  "no-camera": "مفيش كاميرا على الجهاز ده. افتح النظام من الموبايل، أو اختر المكان يدويًا.",
  failed: "الكاميرا ما فتحتش. اقفل أي برنامج تاني بيستخدمها وحاول مرة أخرى.",
};

const EVERY_MS = 150;
const MAX_SIDE = 800; // enough detail for a code, and quick to read on an older phone

function failure(error: unknown): Status {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "no-camera";
  return "failed";
}

/** Asks for the camera, shows it, and reads codes on the device itself: no picture is sent or kept. */
export function QrScanner() {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<Status>("starting");
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const view = video.current;
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let rejected = ""; // a code already refused is not asked about again while it stays in view
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });

    function read(): string | null {
      if (!view || !context || view.readyState < view.HAVE_CURRENT_DATA || !view.videoWidth) return null;
      const scale = Math.min(1, MAX_SIDE / Math.max(view.videoWidth, view.videoHeight));
      canvas.width = Math.round(view.videoWidth * scale);
      canvas.height = Math.round(view.videoHeight * scale);
      context.drawImage(view, 0, 0, canvas.width, canvas.height);
      const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
      return jsQR(data, width, height, { inversionAttempts: "dontInvert" })?.data || null;
    }

    async function look() {
      const text = read();
      if (text && text !== rejected) {
        try {
          const { locationId } = await resolveQrAction(text);
          if (stopped) return;
          if (locationId) {
            setStatus("found");
            stop();
            // `scan` tells one scan from the next, so each starts a fresh form.
            router.replace(`/new-ticket?location=${locationId}&scan=${Date.now()}`);
            return;
          }
          rejected = text;
          setNotice("الكود ده مش تابع لمكان متاح في النظام. جرّب كود تاني، أو اختر المكان يدويًا.");
        } catch {
          if (stopped) return;
          setNotice("تعذر الاتصال بالنظام. اتأكد من الإنترنت، وهنحاول تاني لوحدنا.");
          timer = setTimeout(look, 2000);
          return;
        }
      }
      timer = setTimeout(look, EVERY_MS);
    }

    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("", "NotFoundError");
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        // Left the page while the permission question was open: let go of the camera at once.
        if (stopped || !view) return stop();
        view.srcObject = stream;
        await view.play();
        if (stopped) return;
        setStatus("scanning");
        setNotice(null);
        void look();
      } catch (error) {
        if (stopped) return;
        stop();
        setStatus(failure(error));
      }
    }

    function stop() {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
      if (view) view.srcObject = null;
    }

    void start();
    return stop;
  }, [attempt, router]);

  const failed = FAILURES[status];

  return (
    <div className="flex flex-col gap-md">
      {failed ? (
        <Alert tone="error">{failed}</Alert>
      ) : (
        <p role="status" className="text-label-lg text-on-surface-variant">
          {status === "starting" && "اضغط «سماح» لو المتصفح طلب إذن الكاميرا."}
          {status === "scanning" && "الكاميرا شغالة. خلّي الكود كله جوه المربع."}
          {status === "found" && "تم التعرف على المكان. جارٍ فتح البلاغ…"}
        </p>
      )}
      {notice && !failed && <Alert tone="warning">{notice}</Alert>}

      <div hidden={Boolean(failed)} className="relative aspect-square w-full overflow-hidden rounded-md border border-outline bg-ink-950">
        <video ref={video} muted playsInline aria-label="صورة الكاميرا" className="h-full w-full object-cover" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-[16%] rounded-md border-4 border-accent" />
      </div>

      <div className="flex flex-wrap gap-sm">
        {failed && (
          <Button
            onClick={() => {
              setStatus("starting");
              setNotice(null);
              setAttempt((n) => n + 1);
            }}
          >
            المحاولة مرة أخرى
          </Button>
        )}
        <Link href="/new-ticket" className={buttonClass("secondary")}>
          اختيار المكان يدويًا
        </Link>
      </div>
    </div>
  );
}
