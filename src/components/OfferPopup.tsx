"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { usePathname } from "next/navigation";
import {
  AnimatePresence,
  animate,
  motion,
  useDragControls,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "framer-motion";
import { AlertCircle, ArrowRight, Check, Cloud, Gift, ShieldCheck, X } from "lucide-react";
import { Field, submitContactForm } from "./ContactModal";

/* ───────────────────────── Offer configuration ───────────────────────── */

const OFFER = {
  percent: 25,
  /** Sent to the team as "Plan / Interest" so they know the lead came from the offer. */
  leadTag: "25% Offer",
  /**
   * Real end date of the offer, e.g. "2026-12-31T23:59:59+05:30".
   * When set, a live countdown is shown. Leave null to show "Limited-time offer" only.
   */
  endsAt: null as string | null,
};

/** 1) The popup opens this long after the website loads — on every visit. */
const FIRST_DELAY_MS = 5_000;
/** 2) After it is closed, it opens again this long later — every time, scroll or no scroll. */
const REPEAT_AFTER_MS = 30_000;
/** 3) "Leaving" triggers (mouse to the tabs/back/close button, phone flick-up, switching app or tab)
 *     wait at least this long after a close, so the popup doesn't bounce straight back. */
const LEAVE_GAP_MS = 3_000;
/** Pages where the popup never appears. */
const EXCLUDED_PATHS = ["/privacy-policy", "/cookie-policy"];

/* ─────────────────────────────── Helpers ─────────────────────────────── */

function track(event: string, trigger?: string) {
  (window as unknown as { gtag?: (...args: unknown[]) => void }).gtag?.("event", event, {
    offer: OFFER.leadTag,
    ...(trigger ? { trigger } : {}),
  });
}

/** Deterministic pseudo-random in [0,1) so particle layouts stay stable between renders. */
function rand(i: number, seed: number) {
  const x = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

const MOBILE_QUERY = "(max-width: 639px)";
function subscribeMobile(cb: () => void) {
  const mq = window.matchMedia(MOBILE_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
function useIsMobile() {
  return useSyncExternalStore(
    subscribeMobile,
    () => window.matchMedia(MOBILE_QUERY).matches,
    () => false
  );
}

function otherModalOpen() {
  return !!document.querySelector("[data-cb-modal]");
}

function userIsTyping() {
  const el = document.activeElement;
  return !!el && ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

/* ─────────────────────────────── Root ─────────────────────────────── */

export function OfferPopup() {
  const pathname = usePathname() ?? "/";
  const excluded = EXCLUDED_PATHS.some((p) => pathname.endsWith(p));

  const [open, setOpen] = useState(false);
  const [everShown, setEverShown] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  // Live values for the event listeners below (which are attached once).
  const st = useRef({ open: false, submitted: false, excluded: false, shown: 0, closedAt: 0 });
  useEffect(() => {
    st.current.excluded = excluded;
  }, [excluded]);

  const show = useCallback((trigger: string) => {
    const s = st.current;
    if (s.open || s.submitted || s.excluded || otherModalOpen() || userIsTyping()) return false;
    s.open = true;
    s.shown += 1;
    setOpen(true);
    setEverShown(true);
    track("offer_popup_view", trigger);
    return true;
  }, []);

  useEffect(() => {
    const s = st.current;
    const sinceClose = () => Date.now() - s.closedAt; // huge until the first close

    // 1) On load, after FIRST_DELAY_MS (retries every 2s if the visitor is busy in another form).
    let firstTimer = 0;
    const first = () => {
      if (s.shown > 0) return;
      if (!show("load")) firstTimer = window.setTimeout(first, 2000);
    };
    firstTimer = window.setTimeout(first, FIRST_DELAY_MS);

    // 2) After a close: open again REPEAT_AFTER_MS later (checked every second, so if the
    //    visitor is busy typing in another form it opens as soon as they're done).
    const repeatTimer = window.setInterval(() => {
      if (s.closedAt && sinceClose() >= REPEAT_AFTER_MS) show("repeat_30s");
    }, 1000);

    // 3b) Phone "leaving": a quick flick back up the page.
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    let samples: { y: number; t: number }[] = [];
    const onScroll = () => {
      // Upward distance travelled in the last 400ms (works with smooth/momentum scrolling).
      const now = performance.now();
      const y = window.scrollY;
      samples.push({ y, t: now });
      samples = samples.filter((p) => now - p.t <= 400);
      const movedUp = Math.max(...samples.map((p) => p.y)) - y;
      if (coarse && movedUp >= 200 && sinceClose() >= LEAVE_GAP_MS) {
        samples = [];
        show("leave_flick");
      }
    };

    // 3a) Computer "leaving": the mouse goes up out of the page (tabs, back, close button).
    const onMouseOut = (e: MouseEvent) => {
      if (!e.relatedTarget && e.clientY < 10 && sinceClose() >= LEAVE_GAP_MS) show("leave_mouse");
    };

    // 3c) Phone & computer: switching to another app or tab — the popup is waiting when they return.
    const onVisibility = () => {
      if (document.visibilityState === "hidden" && sinceClose() >= LEAVE_GAP_MS) show("leave_tab");
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("mouseout", onMouseOut);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(firstTimer);
      window.clearInterval(repeatTimer);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("mouseout", onMouseOut);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [show]);

  const close = useCallback(() => {
    st.current.open = false;
    st.current.closedAt = Date.now();
    setOpen(false);
  }, []);

  const handleSubmitted = useCallback(() => {
    st.current.submitted = true;
    setSubmitted(true);
    track("offer_popup_submit");
  }, []);

  return (
    <>
      <OfferDialog isOpen={open && !excluded} onClose={close} onSubmitted={handleSubmitted} />
      <OfferPill
        visible={everShown && !open && !submitted && !excluded}
        onOpen={() => {
          st.current.open = true;
          setOpen(true);
          track("offer_pill_click");
        }}
      />
    </>
  );
}

/* ─────────────────────────────── Dialog ─────────────────────────────── */

function OfferDialog({
  isOpen,
  onClose,
  onSubmitted,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const isMobile = useIsMobile();
  const dragControls = useDragControls();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Esc to close, lock page scroll, move focus into the dialog.
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    const prevFocus = document.activeElement as HTMLElement | null;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCloseRef.current();
    window.addEventListener("keydown", onKey);
    const focusTimer = window.setTimeout(() => dialogRef.current?.focus(), 50);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
      window.clearTimeout(focusTimer);
      prevFocus?.focus?.();
    };
  }, [isOpen]);

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            key="offer-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35 }}
            onClick={onClose}
            className="fixed inset-0 z-[110] bg-[#020409]/40 backdrop-blur-[2px]"
          />

          <div
            key="offer-wrap"
            className="pointer-events-none fixed inset-0 z-[111] flex items-end justify-center sm:items-center sm:p-6"
          >
            <motion.div
              ref={dialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="offer-title"
              tabIndex={-1}
              initial={isMobile ? { y: "100%" } : { opacity: 0, scale: 0.88, y: 40, rotateX: 12 }}
              animate={isMobile ? { y: 0 } : { opacity: 1, scale: 1, y: 0, rotateX: 0 }}
              exit={isMobile ? { y: "100%" } : { opacity: 0, scale: 0.92, y: 20 }}
              transition={{ type: "spring", damping: 26, stiffness: 260 }}
              drag={isMobile ? "y" : false}
              dragControls={dragControls}
              dragListener={false}
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0, bottom: 0.7 }}
              onDragEnd={(_, info) => {
                if (info.offset.y > 120 || info.velocity.y > 600) onClose();
              }}
              style={{ transformPerspective: 1200 }}
              className="offer-border pointer-events-auto relative w-full rounded-t-3xl p-[1.5px] shadow-[0_0_120px_-30px_rgba(34,229,255,0.55)] outline-none sm:max-w-[760px] sm:rounded-3xl"
            >
              <div className="relative flex max-h-[85dvh] flex-col overflow-y-auto rounded-t-[calc(1.5rem-1.5px)] bg-[#060912] sm:rounded-[calc(1.5rem-1.5px)] md:grid md:grid-cols-[0.85fr_1.15fr] md:overflow-hidden">
                {/* Mobile drag handle */}
                <div
                  onPointerDown={(e) => dragControls.start(e)}
                  className="absolute left-0 right-0 top-0 z-20 flex h-6 cursor-grab touch-none items-center justify-center sm:hidden"
                >
                  <span className="h-1 w-10 rounded-full bg-white/30" />
                </div>

                <button
                  onClick={onClose}
                  className="absolute right-4 top-4 z-30 rounded-full border border-white/10 bg-black/30 p-2 text-muted backdrop-blur transition-colors hover:bg-white/10 hover:text-white"
                  aria-label="Close offer"
                >
                  <X className="h-4 w-4" />
                </button>

                <OfferVisual />
                <OfferForm onSubmitted={onSubmitted} onClose={onClose} />
              </div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  );
}

/* ───────────────────────────── Left: visual ───────────────────────────── */

const PARTICLES = Array.from({ length: 22 }, (_, i) => ({
  left: rand(i, 1) * 100,
  top: 40 + rand(i, 2) * 60,
  size: 2 + rand(i, 3) * 3,
  duration: 5 + rand(i, 4) * 6,
  delay: rand(i, 5) * 6,
  color: ["#22e5ff", "#8b5cf6", "#ff5fae", "#ffffff"][i % 4],
}));

function OfferVisual() {
  const reduce = useReducedMotion();

  return (
    <div className="relative isolate shrink-0 overflow-hidden px-5 pb-4 pt-7 sm:p-6 md:flex md:flex-col md:justify-center md:p-7">
      {/* Aurora blobs */}
      <motion.div
        aria-hidden
        className="absolute -left-20 -top-24 -z-10 h-72 w-72 rounded-full opacity-60 blur-[70px]"
        style={{ background: "radial-gradient(circle, var(--accent-cyan), transparent 70%)" }}
        animate={reduce ? undefined : { x: [0, 40, -10, 0], y: [0, 30, 60, 0], scale: [1, 1.15, 0.95, 1] }}
        transition={{ duration: 14, repeat: Infinity, ease: "easeInOut" }}
      />
      <motion.div
        aria-hidden
        className="absolute -bottom-28 -right-16 -z-10 h-80 w-80 rounded-full opacity-60 blur-[80px]"
        style={{ background: "radial-gradient(circle, var(--accent-violet), transparent 70%)" }}
        animate={reduce ? undefined : { x: [0, -50, 10, 0], y: [0, -40, -10, 0], scale: [1, 0.9, 1.2, 1] }}
        transition={{ duration: 16, repeat: Infinity, ease: "easeInOut" }}
      />
      <motion.div
        aria-hidden
        className="absolute left-1/3 top-1/2 -z-10 h-48 w-48 rounded-full opacity-40 blur-[70px]"
        style={{ background: "radial-gradient(circle, var(--accent-pink), transparent 70%)" }}
        animate={reduce ? undefined : { x: [0, 60, -40, 0], y: [0, -30, 20, 0] }}
        transition={{ duration: 18, repeat: Infinity, ease: "easeInOut" }}
      />
      <div aria-hidden className="bg-grid absolute inset-0 -z-10 opacity-60" />

      {/* Drifting clouds */}
      {!reduce && (
        <>
          <motion.div
            aria-hidden
            className="absolute right-8 top-16 -z-10 text-white/[0.07]"
            animate={{ x: [0, -18, 0], y: [0, 6, 0] }}
            transition={{ duration: 9, repeat: Infinity, ease: "easeInOut" }}
          >
            <Cloud className="h-20 w-20" strokeWidth={1} />
          </motion.div>
          <motion.div
            aria-hidden
            className="absolute bottom-10 left-6 -z-10 text-white/[0.06]"
            animate={{ x: [0, 22, 0], y: [0, -8, 0] }}
            transition={{ duration: 11, repeat: Infinity, ease: "easeInOut" }}
          >
            <Cloud className="h-14 w-14" strokeWidth={1} />
          </motion.div>
        </>
      )}

      {/* Rising data particles */}
      {!reduce &&
        PARTICLES.map((p, i) => (
          <motion.span
            key={i}
            aria-hidden
            className="absolute -z-10 rounded-full"
            style={{
              left: `${p.left}%`,
              top: `${p.top}%`,
              width: p.size,
              height: p.size,
              background: p.color,
              boxShadow: `0 0 8px ${p.color}`,
            }}
            animate={{ y: [0, -140], opacity: [0, 1, 0] }}
            transition={{ duration: p.duration, delay: p.delay, repeat: Infinity, ease: "easeOut" }}
          />
        ))}

      {/* Content */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.15, duration: 0.5 }}
        className="inline-flex w-fit items-center gap-2 rounded-full border border-accent-cyan/30 bg-accent-cyan/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-accent-cyan"
      >
        <span className="relative flex h-2 w-2">
          <span className="animate-pulse-ring absolute inline-flex h-full w-full rounded-full bg-accent-cyan" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-accent-cyan" />
        </span>
        Limited-time offer
      </motion.div>

      <div className="mt-3 flex items-end gap-2 md:mt-4">
        <CountUpPercent to={OFFER.percent} />
        <motion.div
          initial={{ opacity: 0, x: -10 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 1.1, duration: 0.5 }}
          className="mb-2 font-display text-xl font-bold leading-none tracking-tight text-white sm:mb-3 sm:text-2xl"
        >
          OFF
        </motion.div>
      </div>

      <motion.p
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.5, duration: 0.5 }}
        className="mt-2 max-w-sm font-display text-base font-semibold leading-snug text-white sm:text-lg"
      >
        Enterprise cloud hosting, for less.
      </motion.p>
      <motion.p
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.6, duration: 0.5 }}
        className="mt-1.5 hidden max-w-sm text-[13px] text-muted/80 sm:block"
      >
        Claim {OFFER.percent}% off. Tell us what you need and our team will reply with a tailored plan.
      </motion.p>

      {OFFER.endsAt && <Countdown endsAt={OFFER.endsAt} />}

      <motion.ul
        initial="hidden"
        animate="show"
        variants={{ show: { transition: { staggerChildren: 0.08, delayChildren: 0.8 } } }}
        className="mt-5 hidden space-y-2 md:block"
      >
        {[
          { icon: Check, text: "99.9% uptime SLA" },
          { icon: Check, text: "24/7 live support" },
          { icon: ShieldCheck, text: "ISO 27001 certified" },
        ].map(({ icon: Icon, text }) => (
          <motion.li
            key={text}
            variants={{ hidden: { opacity: 0, x: -10 }, show: { opacity: 1, x: 0 } }}
            className="flex items-center gap-2.5 text-[13px] text-white/90"
          >
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-accent-cyan/15 ring-1 ring-accent-cyan/30">
              <Icon className="h-3 w-3 text-accent-cyan" />
            </span>
            {text}
          </motion.li>
        ))}
      </motion.ul>
    </div>
  );
}

function CountUpPercent({ to }: { to: number }) {
  const reduce = useReducedMotion();
  const value = useMotionValue(reduce ? to : 0);
  const rounded = useTransform(value, (v) => Math.round(v));

  useEffect(() => {
    if (reduce) return;
    const controls = animate(value, to, { duration: 1.4, ease: [0.16, 1, 0.3, 1], delay: 0.25 });
    return () => controls.stop();
  }, [reduce, to, value]);

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.7, filter: "blur(12px)" }}
      animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
      transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
      className="relative font-display text-[64px] font-bold leading-[0.85] tracking-tighter sm:text-[84px]"
    >
      {/* Glow layer */}
      <span
        aria-hidden
        className="absolute inset-0 select-none text-accent-cyan opacity-60 blur-2xl"
      >
        {to}%
      </span>
      <span className="relative bg-gradient-to-br from-white via-accent-cyan to-accent-violet bg-clip-text text-transparent">
        <motion.span>{rounded}</motion.span>%
      </span>
    </motion.div>
  );
}

function Countdown({ endsAt }: { endsAt: string }) {
  const end = new Date(endsAt).getTime();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const left = Math.max(0, end - now);
  if (Number.isNaN(end) || left === 0) return null;

  const parts = [
    { label: "Days", value: Math.floor(left / 86_400_000) },
    { label: "Hrs", value: Math.floor(left / 3_600_000) % 24 },
    { label: "Min", value: Math.floor(left / 60_000) % 60 },
    { label: "Sec", value: Math.floor(left / 1000) % 60 },
  ];

  return (
    <div className="mt-5">
      <div className="mb-2 text-[11px] font-medium uppercase tracking-[0.14em] text-muted/70">Offer ends in</div>
      <div className="flex gap-2">
        {parts.map((p) => (
          <div
            key={p.label}
            className="flex w-14 flex-col items-center rounded-xl border border-white/10 bg-white/[0.04] py-2 backdrop-blur"
          >
            <div className="relative h-6 overflow-hidden font-mono text-lg font-bold tabular-nums text-white">
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span
                  key={p.value}
                  initial={{ y: -18, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: 18, opacity: 0 }}
                  transition={{ duration: 0.3 }}
                  className="block"
                >
                  {String(p.value).padStart(2, "0")}
                </motion.span>
              </AnimatePresence>
            </div>
            <div className="text-[10px] uppercase tracking-wider text-muted/60">{p.label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ───────────────────────────── Right: form ───────────────────────────── */

function OfferForm({ onSubmitted, onClose }: { onSubmitted: () => void; onClose: () => void }) {
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setStatus("sending");
    setErrorMsg("");
    const result = await submitContactForm(e.currentTarget);
    if (result.ok) {
      setStatus("sent");
      onSubmitted();
    } else {
      setStatus("error");
      setErrorMsg(result.message);
    }
  }

  return (
    <div className="relative shrink-0 border-t border-white/[0.06] p-5 sm:p-6 md:max-h-[85dvh] md:overflow-y-auto md:border-l md:border-t-0">
      <AnimatePresence mode="wait">
        {status === "sent" ? (
          <SuccessState key="sent" onClose={onClose} />
        ) : (
          <motion.div
            key="form"
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ delay: 0.2, duration: 0.45 }}
          >
            <h3 id="offer-title" className="pr-10 font-display text-lg font-semibold text-white">
              Claim your {OFFER.percent}% off
            </h3>
            <p className="mt-1 text-[13px] text-muted/80">
              Our team replies with a plan, not a sales pitch.
            </p>

            <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-3">
                <Field compact idPrefix="offer" label="First Name" name="first_name" placeholder="Jane" required />
                <Field compact idPrefix="offer" label="Last Name" name="last_name" placeholder="Doe" />
                <Field compact idPrefix="offer" label="Work email" name="email" type="email" placeholder="jane@company.com" required />
                <Field compact idPrefix="offer" label="Phone" name="phone" type="tel" placeholder="+91 98765 43210" required />
                <Field
                  compact
                  idPrefix="offer"
                  label="Plan / Interest"
                  name="select_price"
                  placeholder="VPS Basic, VPS Medium, Custom..."
                  defaultValue={OFFER.leadTag}
                />
                <Field compact idPrefix="offer" label="Company" name="company" placeholder="Acme Inc." />
              </div>
              <div>
                <label htmlFor="offer-comments" className="mb-1 block text-xs font-medium text-muted">
                  Message
                </label>
                <textarea
                  id="offer-comments"
                  name="comments"
                  rows={2}
                  required
                  placeholder="Tell us about your infrastructure needs"
                  className="w-full resize-none rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-sm text-white placeholder:text-muted/60 outline-none transition-colors focus:border-accent-cyan/50"
                />
              </div>

              {status === "error" && (
                <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={status === "sending"}
                className="animate-gradient-x group relative mt-1 inline-flex w-full items-center justify-center gap-2 overflow-hidden rounded-full bg-gradient-to-r from-accent-cyan via-accent-violet to-accent-pink px-6 py-3 text-sm font-bold text-[#05070d] shadow-[0_8px_30px_-8px_rgba(139,92,246,0.7)] transition-transform hover:scale-[1.02] disabled:opacity-60"
              >
                <span
                  aria-hidden
                  className="animate-offer-shimmer pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/50 to-transparent"
                />
                <span className="relative">{status === "sending" ? "Sending..." : "Send request"}</span>
                {status !== "sending" && (
                  <ArrowRight className="relative h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                )}
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const CONFETTI = Array.from({ length: 40 }, (_, i) => {
  const angle = rand(i, 7) * Math.PI * 2;
  const dist = 80 + rand(i, 8) * 140;
  return {
    x: Math.cos(angle) * dist,
    y: Math.sin(angle) * dist - 40,
    rotate: rand(i, 9) * 540 - 270,
    w: 5 + rand(i, 10) * 6,
    h: 3 + rand(i, 11) * 4,
    color: ["#22e5ff", "#8b5cf6", "#ff5fae", "#ffffff", "#ff6b52"][i % 5],
  };
});

function SuccessState({ onClose }: { onClose: () => void }) {
  const reduce = useReducedMotion();

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.94 }}
      animate={{ opacity: 1, scale: 1 }}
      className="relative flex min-h-[340px] flex-col items-center justify-center gap-3 text-center"
    >
      {!reduce && (
        <div aria-hidden className="pointer-events-none absolute left-1/2 top-[38%]">
          {CONFETTI.map((c, i) => (
            <motion.span
              key={i}
              className="absolute rounded-[2px]"
              style={{ width: c.w, height: c.h, background: c.color }}
              initial={{ x: 0, y: 0, opacity: 1, rotate: 0 }}
              animate={{ x: c.x, y: [0, c.y, c.y + 120], opacity: [1, 1, 0], rotate: c.rotate }}
              transition={{ duration: 1.6, ease: [0.16, 1, 0.3, 1] }}
            />
          ))}
        </div>
      )}

      <div className="relative flex h-20 w-20 items-center justify-center rounded-full bg-accent-cyan/10 ring-1 ring-accent-cyan/40 shadow-[0_0_60px_-10px_rgba(34,229,255,0.7)]">
        <svg viewBox="0 0 52 52" className="h-11 w-11" fill="none">
          <motion.path
            d="M14 27 L22 35 L38 18"
            stroke="var(--accent-cyan)"
            strokeWidth={4}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.6, delay: 0.25, ease: "easeOut" }}
          />
        </svg>
      </div>

      <h3 id="offer-title" className="mt-2 font-display text-2xl font-semibold text-white">
        You&apos;re in!
      </h3>
      <p className="max-w-xs text-sm text-muted/80">
        Your {OFFER.percent}% offer request is received. A member of our team will follow up shortly.
      </p>
      <button
        onClick={onClose}
        className="mt-4 rounded-full border border-white/10 bg-white/[0.03] px-6 py-2 text-sm font-medium text-white transition-colors hover:bg-white/10"
      >
        Close
      </button>
    </motion.div>
  );
}

/* ───────────────────────────── Floating pill ───────────────────────────── */

/** Height of the cookie banner while it is on screen, so the pill can sit above it. */
function useCookieBannerHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    let el: Element | null = null;
    let ro: ResizeObserver | null = null;
    const attach = () => {
      const next = document.querySelector("[data-cookie-banner]");
      if (next === el) return;
      ro?.disconnect();
      ro = null;
      el = next;
      if (el) {
        const target = el;
        ro = new ResizeObserver(() => setHeight(target.getBoundingClientRect().height));
        ro.observe(target);
      } else {
        setHeight(0);
      }
    };
    const raf = requestAnimationFrame(attach);
    const mo = new MutationObserver(attach);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(raf);
      mo.disconnect();
      ro?.disconnect();
    };
  }, []);
  return height;
}

function OfferPill({ visible, onOpen }: { visible: boolean; onOpen: () => void }) {
  const bannerHeight = useCookieBannerHeight();
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0, y: 30, scale: 0.8 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 30, scale: 0.8 }}
          transition={{ type: "spring", damping: 18, stiffness: 240, delay: 0.4 }}
          style={bannerHeight ? { bottom: bannerHeight + 16 } : undefined}
          className="fixed bottom-5 right-5 z-[60] sm:bottom-6 sm:right-6"
        >
          <div className="relative">
            <span
              aria-hidden
              className="animate-pulse-ring absolute inset-0 rounded-full bg-accent-violet/40"
            />
            <div className="offer-border relative rounded-full p-[1.5px] shadow-[0_10px_40px_-10px_rgba(139,92,246,0.8)]">
              <button
                onClick={onOpen}
                className="flex items-center gap-2.5 rounded-full bg-[#070a14] py-2.5 pl-3 pr-4 text-sm font-semibold text-white transition-colors hover:bg-[#0d1220]"
                aria-label={`Open ${OFFER.percent}% off offer`}
              >
                <motion.span
                  animate={{ rotate: [0, -12, 12, -6, 0] }}
                  transition={{ duration: 0.9, repeat: Infinity, repeatDelay: 3 }}
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-accent-cyan to-accent-violet"
                >
                  <Gift className="h-3.5 w-3.5 text-white" />
                </motion.span>
                <span className="bg-gradient-to-r from-white to-accent-cyan bg-clip-text text-transparent">
                  {OFFER.percent}% OFF
                </span>
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
