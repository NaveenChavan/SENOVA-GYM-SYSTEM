import { useEffect, useId, useRef, useState } from "react";
import { formatDate } from "../utils/displayFormat";
import "./PayuTestCheckout.css";

const plans = [
  { id: "monthly", name: "Monthly", price: "₹500", period: "/ month" },
  { id: "annual", name: "Yearly", price: "₹5,000", period: "/ year", saving: "Save ₹1,000 a year" },
];

const statusCopy = {
  pending: "Waiting for payment confirmation",
  failed: "Payment failed. You can start a new test payment.",
  paid: "Test payment verified",
};

export default function PayuTestCheckout({ signedIn, invoke, refreshLicense }) {
  const id = useId();
  const inFlight = useRef(false);
  const [plan, setPlan] = useState("monthly");
  const [phone, setPhone] = useState("");
  const [order, setOrder] = useState(null);
  const [incompletePlan, setIncompletePlan] = useState(null);
  const [busy, setBusy] = useState(signedIn ? "load" : "");
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    if (!signedIn) return;
    let current = true;
    invoke({ action: "load" }).then(result => {
      if (!current) return;
      if (!result?.success) {
        setError(result?.error || "Could not load the sandbox order.");
        return;
      }
      const { order: known, incompletePlan: incomplete } = result.data;
      setOrder(known);
      setIncompletePlan(incomplete ?? null);
      if (known?.plan || incomplete) setPlan(known?.plan || incomplete);
    }).catch(() => {
      if (current) setError("Could not load the sandbox order.");
    }).finally(() => {
      if (current) setBusy("");
    });
    return () => { current = false; };
  }, [invoke, signedIn]);

  async function request(action) {
    if (inFlight.current || busy) return;
    inFlight.current = true;
    setBusy(action);
    setError("");
    setFeedback("");
    try {
      const result = await invoke(action === "start" ? { action, plan, phone } : { action });
      if (!result?.success) throw new Error(result?.error || "Could not update the test checkout.");
      const next = result.data;
      setOrder(next.order ?? null);
      if (next.order) setIncompletePlan(null);
      if (next.browserOpened) {
        setPhone("");
        setFeedback("Continue in your browser, then return here to check the payment.");
      } else if (next.order?.status === "paid" && action === "check") {
        if (next.licenseUpdated) {
          await refreshLicense();
          setFeedback("The test license was refreshed on this computer.");
        } else {
          setFeedback("Payment is verified. Use Check payment again to refresh the test license.");
        }
      }
    } catch (problem) {
      setError(problem.message || "Could not update the test checkout.");
    } finally {
      inFlight.current = false;
      setBusy("");
    }
  }

  const pending = order?.status === "pending";
  const planLocked = Boolean(pending || incompletePlan);
  const mainLabel = pending ? "Reopen PayU test checkout" : "Continue to PayU";
  return (
    <section className="payu-checkout" aria-labelledby={id + "-heading"} aria-busy={Boolean(busy)}>
      <header className="payu-checkout__heading">
        <h5 id={id + "-heading"}>LiftRoster subscription</h5>
        <p>PayU Test Mode · Use sandbox payment details</p>
      </header>
      {!signedIn ? <p className="payu-checkout__hint">Sign in with Google above to test checkout.</p> : (
        <>
          <form className="payu-checkout__form" onSubmit={event => { event.preventDefault(); void request("start"); }}>
            <fieldset className="payu-checkout__plans" disabled={Boolean(busy) || planLocked}>
              <legend>Billing period</legend>
              {plans.map(item => (
                <label key={item.id} className="payu-checkout__option">
                  <input name={id + "-plan"} type="radio" value={item.id} checked={plan === item.id}
                    onChange={() => setPlan(item.id)} />
                  <span>
                    <span className="payu-checkout__name">{item.name}</span>
                    <span className="payu-checkout__price">{item.price} <small>{item.period}</small></span>
                    {item.saving && <small className="payu-checkout__saving">{item.saving}</small>}
                  </span>
                </label>
              ))}
            </fieldset>
            <div className="payu-checkout__actions">
              <label htmlFor={id + "-phone"}>Test mobile number
                <input id={id + "-phone"} type="tel" inputMode="tel" autoComplete="off" required maxLength={32}
                  value={phone} disabled={Boolean(busy)} onChange={event => setPhone(event.target.value)} />
              </label>
              <button className="payu-checkout__primary" type="submit" disabled={Boolean(busy) || !phone.trim()}>
                {busy === "start" ? "Opening PayU…" : mainLabel}
              </button>
            </div>
          </form>
          <div className="payu-checkout__status" role="status" aria-live="polite">
            {busy === "load" && <p>Loading test order…</p>}
            {order && <p><strong>{statusCopy[order.status]}</strong>{order.status === "paid"
              ? <span> · License through {formatDate(order.licenseExpiresAt.slice(0, 10))}</span> : null}</p>}
            {feedback && <p>{feedback}</p>}
          </div>
          {error && <p className="payu-checkout__error" role="alert">{error}</p>}
          {order && order.status !== "failed" && (
            <button className="payu-checkout__secondary" type="button" disabled={Boolean(busy)}
              onClick={() => void request("check")}>
              {busy === "check" ? "Checking payment…" : "Check payment"}
            </button>
          )}
        </>
      )}
    </section>
  );
}
