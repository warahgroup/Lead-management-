"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { MetaSetup, ShopView } from "../types";

// Meta's Embedded Signup with "coexistence": the shop keeps using its
// WhatsApp Business app on the same number while the bot answers.

interface FbSdk {
  init: (o: Record<string, unknown>) => void;
  login: (cb: (r: { authResponse?: { code?: string } | null }) => void, o: Record<string, unknown>) => void;
}

function fb(): FbSdk | undefined {
  return (window as unknown as { FB?: FbSdk }).FB;
}

function loadSdk(meta: MetaSetup): Promise<void> {
  return new Promise((resolve, reject) => {
    if (fb()) return resolve();
    (window as unknown as { fbAsyncInit: () => void }).fbAsyncInit = () => {
      fb()!.init({ appId: meta.appId, autoLogAppEvents: true, xfbml: false, version: meta.graphVersion });
      resolve();
    };
    const s = document.createElement("script");
    s.src = "https://connect.facebook.net/en_US/sdk.js";
    s.async = true;
    s.crossOrigin = "anonymous";
    s.onerror = () => reject(new Error("Couldn't load Facebook. Check your internet and try again."));
    document.body.appendChild(s);
  });
}

export function ConnectWhatsApp({ shop, demo, meta }: { shop: ShopView; demo: boolean; meta: MetaSetup }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const session = useRef<{ wabaId?: string; phoneNumberId?: string }>({});

  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (typeof e.origin !== "string" || !/^https:\/\/([a-z0-9-]+\.)*facebook\.com$/.test(e.origin)) return;
      try {
        const data = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
        if (data?.type !== "WA_EMBEDDED_SIGNUP") return;
        if (String(data.event || "").startsWith("FINISH")) {
          session.current = { wabaId: data.data?.waba_id, phoneNumberId: data.data?.phone_number_id };
        } else if (data.event === "CANCEL") {
          setBusy(false);
        }
      } catch {
        /* not a message for us */
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  if (shop.connected) {
    return (
      <div className="card">
        <div className="row">
          <h2 style={{ margin: 0 }}>WhatsApp</h2>
          <span className={`badge ${shop.botEnabled ? "on" : "off"}`}>{shop.botEnabled ? "Bot is on" : "Bot is off"}</span>
          {shop.quality && shop.quality !== "GREEN" && <span className="badge warn">Number quality: {shop.quality}</span>}
        </div>
        <p className="muted" style={{ marginTop: 8, marginBottom: 0 }}>
          Connected{shop.displayPhone ? ` to ${shop.displayPhone}` : ""}. Keep using your WhatsApp Business app as usual; the bot answers when you don&apos;t.
        </p>
      </div>
    );
  }

  async function connect() {
    setError("");
    setBusy(true);
    try {
      if (demo || !meta.appId || !meta.configId) {
        await api("/api/shop/connect", "POST", {});
        window.location.reload();
        return;
      }
      await loadSdk(meta);
      fb()!.login(
        (resp) => {
          const code = resp.authResponse?.code;
          if (!code) {
            setBusy(false);
            return;
          }
          // The pop-up sends the number details around the same time as this callback.
          const started = Date.now();
          const finish = async () => {
            const { wabaId, phoneNumberId } = session.current;
            if ((!wabaId || !phoneNumberId) && Date.now() - started < 5000) {
              setTimeout(finish, 300);
              return;
            }
            if (!wabaId || !phoneNumberId) {
              setError("Facebook didn't send the number details. Please try again.");
              setBusy(false);
              return;
            }
            try {
              await api("/api/shop/connect", "POST", { code, wabaId, phoneNumberId });
              window.location.reload();
            } catch (err) {
              setError((err as Error).message);
              setBusy(false);
            }
          };
          void finish();
        },
        {
          config_id: meta.configId,
          response_type: "code",
          override_default_response_type: true,
          extras: { setup: {}, featureType: "whatsapp_business_app_onboarding", sessionInfoVersion: "3" },
        },
      );
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <h2>Connect your WhatsApp Business number</h2>
      <ol className="steps">
        <li>Keep your phone with the WhatsApp Business app nearby.</li>
        <li>Press the button and log in with Facebook.</li>
        <li>Pick your business and your number, then scan the code with the WhatsApp Business app.</li>
      </ol>
      <p className="small muted">Your chats and contacts stay in your app. Nothing changes for your customers.</p>
      {error && <div className="notice error">{error}</div>}
      <button className="btn" onClick={connect} disabled={busy}>
        {busy ? "Connecting…" : demo ? "Connect (demo)" : "Connect WhatsApp"}
      </button>
    </div>
  );
}
