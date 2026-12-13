"use client";

import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { deletePushSubscriptionAction, savePushSubscriptionAction, setPreferenceAction } from "@/lib/notifications/actions";
import type { NotificationSetting } from "@/lib/notifications/load";
import { Alert, Badge, buttonClass } from "@/components/ui";
import { playChime, setSoundEnabled, soundEnabled, subscribeSound, unlockAudio } from "@/components/notifications/sound";

/** One switch per type; mandatory ones are shown locked (§13.6). */
export function PreferenceList({ settings }: { settings: NotificationSetting[] }) {
  const [values, setValues] = useState(() => Object.fromEntries(settings.map((s) => [s.code, s.enabled])));
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function toggle(code: string, enabled: boolean) {
    setValues((v) => ({ ...v, [code]: enabled }));
    setError(null);
    startTransition(async () => {
      const res = await setPreferenceAction(code, enabled);
      if (!res.ok) {
        setValues((v) => ({ ...v, [code]: !enabled }));
        setError(res.message ?? "تعذر الحفظ.");
      }
    });
  }

  return (
    <div className="flex flex-col gap-sm">
      {error && <Alert tone="error">{error}</Alert>}
      <ul className="flex flex-col divide-y divide-outline">
        {settings.map((s) => (
          <li key={s.code} className="flex items-center justify-between gap-md py-sm">
            <label htmlFor={`pref-${s.code}`} className="text-body-md text-on-surface">
              {s.name_ar}
            </label>
            {s.mandatory ? (
              <Badge tone="neutral">إجباري</Badge>
            ) : (
              <input
                id={`pref-${s.code}`}
                type="checkbox"
                role="switch"
                checked={values[s.code]}
                onChange={(e) => toggle(s.code, e.target.checked)}
                className="h-5 w-9 cursor-pointer accent-primary"
              />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SoundSetting() {
  const on = useSyncExternalStore(subscribeSound, soundEnabled, () => true);
  return (
    <div className="flex flex-wrap items-center justify-between gap-md">
      <label htmlFor="sound" className="text-body-md">
        صوت عند وصول إشعار جديد (على هذا الجهاز)
      </label>
      <div className="flex items-center gap-sm">
        <button
          type="button"
          className={buttonClass("secondary")}
          onClick={() => {
            unlockAudio();
            playChime();
          }}
        >
          تجربة الصوت
        </button>
        <input
          id="sound"
          type="checkbox"
          role="switch"
          checked={on}
          onChange={(e) => setSoundEnabled(e.target.checked)}
          className="h-5 w-9 cursor-pointer accent-primary"
        />
      </div>
    </div>
  );
}

type PushState = "loading" | "unsupported" | "no-key" | "denied" | "off" | "on";

function urlBase64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** Browser push (§13.1): when it is not possible, in-app notifications still work. */
export function PushSetting({ publicKey }: { publicKey: string | null }) {
  const [state, setState] = useState<PushState>("loading");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    async function detect(): Promise<PushState> {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
      if (!publicKey) return "no-key";
      if (Notification.permission === "denied") return "denied";
      try {
        const reg = await navigator.serviceWorker.register("/sw.js");
        return (await reg.pushManager.getSubscription()) ? "on" : "off";
      } catch {
        return "unsupported";
      }
    }
    void detect().then(setState);
  }, [publicKey]);

  function enable() {
    setMessage(null);
    startTransition(async () => {
      try {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setState(permission === "denied" ? "denied" : "off");
          return;
        }
        const reg = await navigator.serviceWorker.register("/sw.js");
        await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToBytes(publicKey!) });
        const res = await savePushSubscriptionAction(sub.toJSON(), navigator.userAgent);
        if (!res.ok) {
          await sub.unsubscribe();
          setMessage(res.message ?? "تعذر التفعيل.");
          return;
        }
        setState("on");
      } catch {
        setMessage("هذا المتصفح لم يسمح بإشعارات Push. الإشعارات داخل النظام تعمل كالمعتاد.");
      }
    });
  }

  function disable() {
    setMessage(null);
    startTransition(async () => {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await deletePushSubscriptionAction(sub.endpoint);
        await sub.unsubscribe();
      }
      setState("off");
    });
  }

  const text: Record<PushState, string> = {
    loading: "جارٍ التحقق…",
    unsupported: "هذا المتصفح لا يدعم إشعارات Push. على iPhone: أضف الموقع إلى الشاشة الرئيسية أولًا.",
    "no-key": "إشعارات Push غير مفعّلة على الخادم بعد.",
    denied: "رفضت الإذن من قبل. اسمح بالإشعارات من إعدادات المتصفح لهذا الموقع ثم أعد تحميل الصفحة.",
    off: "غير مفعّلة على هذا المتصفح.",
    on: "مفعّلة على هذا المتصفح: تصلك الإشعارات حتى والتطبيق مغلق.",
  };

  return (
    <div className="flex flex-col gap-sm">
      <div className="flex flex-wrap items-center justify-between gap-md">
        <p className="text-body-md text-on-surface-variant">{text[state]}</p>
        {state === "off" && (
          <button type="button" className={buttonClass("primary")} onClick={enable} disabled={pending}>
            تفعيل إشعارات المتصفح
          </button>
        )}
        {state === "on" && (
          <button type="button" className={buttonClass("secondary")} onClick={disable} disabled={pending}>
            إيقافها على هذا المتصفح
          </button>
        )}
      </div>
      {message && <Alert tone="warning">{message}</Alert>}
    </div>
  );
}
