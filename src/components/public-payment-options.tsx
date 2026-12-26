"use client";

import { useEffect, useState } from "react";

type PaymentOption = {
  method: string;
  label: string;
  description: string;
  base_amount: number;
  fee_percent: number;
  processing_fee: number;
  payable_amount: number;
  instructions: string | null;
  available: boolean;
  payment_link: string | null;
};

type PaymentData = {
  reference?: string | null;
  currency: string;
  agreement_signed: boolean;
  /** Owner, 2026-12-18: approved, but the deposit was not paid in time — the КП is annulled. */
  expired?: boolean;
  suggested_base_amount: number;
  deposit: {
    deposit_id: string;
    status: string;
    paid_at: string | Date | null;
    selected_method: string | null;
    base_amount: number;
  } | null;
  options: PaymentOption[];
};

function formatMoney(amount: number, currency: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency || "USD",
  }).format(amount);
}

export function PublicPaymentOptions({
  accessToken,
  initialData,
  language = "en",
  refreshKey = 0,
  staffPreview = false,
}: {
  accessToken: string;
  initialData: PaymentData;
  language?: "en" | "ru";
  refreshKey?: number;
  /** Owner, 2026-12-20: the team's preview from the CRM shows the deposit but never pays. */
  staffPreview?: boolean;
}) {
  const [data, setData] = useState(initialData);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (refreshKey === 0) return;
    void fetch(`/api/public/proposals/${accessToken}/payments`, { cache: "no-store" })
      .then((response) => response.json())
      .then((payload) => {
        if (payload?.data) setData(payload.data);
      });
  }, [accessToken, refreshKey]);

  const ru = language === "ru";
  const paid = data.deposit?.status === "paid";
  const baseAmount = data.deposit?.base_amount ?? data.suggested_base_amount;

  async function selectMethod(option: PaymentOption) {
    if (paid || !option.available || staffPreview) return;
    setSaving(option.method);
    setError(null);
    try {
      const response = await fetch(`/api/public/proposals/${accessToken}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method: option.method }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(
          payload?.errors?.[0]?.message || payload?.error?.message || (ru ? "Не удалось выбрать способ оплаты." : "Unable to select payment method."),
        );
      }
      setData(payload.data);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : (ru ? "Не удалось выбрать способ оплаты." : "Unable to select payment method."));
    } finally {
      setSaving(null);
    }
  }

  if (!paid && baseAmount <= 0) {
    return <section className="proposal-section proposal-payment-section">
      <h2>{ru ? "Аванс не требуется" : "No deposit required"}</h2>
    </section>;
  }

  if (data.expired && !paid) {
    return <section className="proposal-section proposal-payment-section">
      <h2>{ru ? "Срок КП истёк" : "This proposal has expired"}</h2>
      <p>
        {ru
          ? "Аванс не был внесён в срок, поэтому КП больше не действует: цены и условия могли измениться. Свяжитесь с нами, и мы подготовим новое КП."
          : "The deposit was not paid within the validity period, so this proposal is no longer active: prices and terms may have changed. Please contact us and we will prepare an updated proposal."}
      </p>
      <p><a href="tel:+14243250512">(424) 325-0512</a></p>
    </section>;
  }

  return (
    <section id="proposal-payment" className="proposal-section proposal-payment-section">
      <div className="proposal-section-kicker">{ru ? "Шаг 2 · Аванс" : "Step 2 · Deposit"}</div>
      <h2>{paid ? (ru ? "Аванс получен" : "Deposit received") : (ru ? "Внести аванс по проекту" : "Pay the project deposit")}</h2>
      {paid ? (
        <p>
          {ru ? "Аванс получен: " : "Deposit received: "}<strong>{formatMoney(baseAmount, data.currency)}</strong>.{" "}
          {ru ? "Спасибо! Следующий шаг — дата работ: менеджер свяжется с вами и назначит день монтажа." : "Thank you! Next comes the work date: your project manager will contact you to schedule the installation."}
        </p>
      ) : (
        <p>
          {ru ? "Сумма к оплате сейчас: " : "Amount due now: "}<strong>{formatMoney(baseAmount, data.currency)}</strong>.{" "}
          {ru
            ? "Zelle и банковский перевод — без комиссии. При оплате картой добавляется комиссия за обработку карты 3%."
            : "Zelle and bank transfer have no fee. Paying by card adds a 3% card processing fee."}
        </p>
      )}

      {staffPreview && !paid ? (
        <div data-team-preview-note style={{ marginTop: 14, padding: 14, borderRadius: 12, background: "rgba(37,99,235,.08)", color: "#0f172a" }}>
          <strong>{ru ? "Просмотр из CRM: согласовать и оплатить КП может только клиент по своей ссылке." : "Team preview: only the client can approve and pay from their own link."}</strong>
        </div>
      ) : !data.agreement_signed && !paid ? (
        <div style={{ marginTop: 14, padding: 14, borderRadius: 12, background: "rgba(37,99,235,.08)" }}>
          <strong>{ru ? "Сначала согласуйте КП (шаг 1)" : "Approve the proposal first (step 1)"}</strong>
          <div style={{ marginTop: 4, opacity: 0.78 }}>
            {ru
              ? "После согласования кнопки оплаты станут активными автоматически."
              : "Payment buttons become active automatically after approval."}
          </div>
        </div>
      ) : null}

      <div style={{ display: "grid", gap: 12, marginTop: 18 }}>
        {data.options.map((option) => {
          const selected = data.deposit?.selected_method === option.method;
          return (
            <div
              key={option.method}
              style={{
                border: selected ? "2px solid currentColor" : "1px solid rgba(15,23,42,.14)",
                borderRadius: 16,
                padding: 16,
                opacity: option.available || paid ? 1 : 0.62,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start" }}>
                <div>
                  <strong>{ru && option.method === "bank_transfer" ? "Банковский перевод" : ru && option.method === "payment_system" ? "Оплата картой" : option.label}</strong>
                  <div style={{ opacity: 0.72, marginTop: 4 }}>
                    {ru
                      ? option.method === "payment_system"
                        ? "Безопасная онлайн-оплата; комиссия включается в итоговую сумму."
                        : "Предпочтительный способ — без комиссии."
                      : option.description}
                  </div>
                </div>
                <strong>{formatMoney(option.payable_amount, data.currency)}</strong>
              </div>

              {option.processing_fee > 0 ? (
                <div style={{ marginTop: 8 }}>
                  {ru ? "Комиссия" : "Processing fee"} {option.fee_percent}%: {formatMoney(option.processing_fee, data.currency)}
                </div>
              ) : null}

              {selected && option.instructions ? (
                <div style={{ marginTop: 12, whiteSpace: "pre-wrap", padding: 12, borderRadius: 12, background: "#f1f5f9", lineHeight: 1.5 }}>
                  {option.method === "zelle" ? (
                    <>
                      <b>{ru ? `Переведите ${formatMoney(option.payable_amount, data.currency)} через Zelle` : `Send ${formatMoney(option.payable_amount, data.currency)} with Zelle`}</b>
                      <br />
                      {ru ? "Получатель: " : "To: "}<b>{option.instructions}</b>
                      {data.reference ? (<><br />{ru ? "В комментарии укажите: " : "Memo: "}<b>{data.reference}</b></>) : null}
                      <br />
                      <span style={{ opacity: 0.75 }}>{ru ? "Мы подтвердим поступление и напишем вам." : "We confirm the payment and let you know."}</span>
                    </>
                  ) : (
                    <>
                      {option.instructions}
                      {data.reference ? (<><br />{ru ? "Назначение платежа: " : "Reference: "}<b>{data.reference}</b></>) : null}
                    </>
                  )}
                </div>
              ) : null}

              {selected && option.method === "payment_system" && option.payment_link && !staffPreview ? (
                // Owner, 2026-11-07: the way into Stripe is the main button of the card, not a small link next to «Selected».
                <a href={option.payment_link} className="proposal-pay-link" style={{ display: "inline-block", marginTop: 14 }}>
                  {ru ? `Оплатить ${formatMoney(option.payable_amount, data.currency)} картой →` : `Pay ${formatMoney(option.payable_amount, data.currency)} by card →`}
                </a>
              ) : null}

              {selected && option.method === "payment_system" && option.available && !option.payment_link ? (
                <div style={{ marginTop: 12, opacity: 0.72 }}>
                  {ru
                    ? "Безопасная форма оплаты готовится. Нажмите «Оплата картой» ещё раз, если нужна новая сессия."
                    : "Secure checkout is being prepared. Choose Online payment again if you need a new payment session."}
                </div>
              ) : null}

              {!option.available && !paid ? (
                <div style={{ marginTop: 12, opacity: 0.72 }}>{ru ? "Этот способ оплаты пока не настроен." : "This payment method is not configured yet."}</div>
              ) : null}

              {!paid && !(selected && option.method === "payment_system" && option.payment_link && !staffPreview) ? (
                <button
                  type="button"
                  onClick={() => selectMethod(option)}
                  disabled={staffPreview || saving !== null || !option.available || !data.agreement_signed}
                  style={{ marginTop: 14 }}
                >
                  {staffPreview && option.available
                    ? (ru ? "Оплачивает клиент" : "The client pays here")
                    : saving === option.method
                    ? (ru ? "Подготовка…" : "Preparing…")
                    : !option.available
                      ? (ru ? "Недоступно" : "Unavailable")
                      : !data.agreement_signed
                        ? (ru ? "Сначала согласуйте КП" : "Approve proposal first")
                      : selected
                        ? (ru ? "Выбрано" : "Selected")
                        : ru
                          ? option.method === "payment_system" ? "Оплатить картой" : option.method === "bank_transfer" ? "Выбрать банковский перевод" : "Выбрать Zelle"
                          : `Choose ${option.label}`}
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      {error ? <p style={{ color: "#b91c1c", marginTop: 12 }}>{error}</p> : null}
    </section>
  );
}
