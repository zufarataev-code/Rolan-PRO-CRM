/**
 * Owner, 2026-12-24: «на 8 мил и на 14 мил… базовая цена… если она сейчас закажет… и видео отправь как вор
 * проникает». The client sees the project's options side by side (film, base and promo price per sq ft,
 * the struck base total, the promo total and when the promo ends, what is included), opens the one he wants
 * to approve, and can watch the film-type video. English only, like the whole page.
 *
 * The video loads nothing but its poster until the client taps play (preload="none").
 */

type ClientOffer = {
  film: string | null;
  area_sqft: number | null;
  base_per_sqft: number | null;
  promo_per_sqft: number | null;
  base_total: number;
  total: number;
  discount: number;
  active: boolean;
  expired: boolean;
  ends_at: string | null;
  days_from_send: number | null;
  includes: string | null;
  video: { src: string; poster: string; title: string } | null;
};

type ClientOption = {
  token: string;
  current: boolean;
  label: string;
  film: string | null;
  area_sqft: number | null;
  base_per_sqft: number | null;
  promo_per_sqft: number | null;
  base_total: number;
  total: number;
  promo_active: boolean;
  ends_at: string | null;
  days_from_send: number | null;
  includes: string | null;
};

function usd(value: number, cents = true) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: cents ? 2 : 0 }).format(value);
}

function rate(value: number) {
  return `${usd(value, !Number.isInteger(value))}/sq ft`;
}

/** «until Dec 27, 12:00 PM PT» — the company's time, the same for every reader (no hydration drift). */
function untilText(endsAt: string | null, daysFromSend: number | null) {
  if (daysFromSend) return `for ${daysFromSend} ${daysFromSend === 1 ? "day" : "days"} from today`;
  if (!endsAt) return "";
  const date = new Date(endsAt);
  const day = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric" }).format(date);
  const time = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" }).format(date);
  // A promo «until New Year» ends at 11:59 PM: the day alone reads better.
  return time === "11:59 PM" ? `through ${day}` : `until ${day}, ${time} PT`;
}

/** «Security film 14 mil · 339.21 sq ft»: the client sees the total area even while the window sizes are hidden. */
function filmLine(film: string | null, area: number | null) {
  const sqft = area && area > 0 ? `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(area)} sq ft` : "";
  return [film, sqft].filter(Boolean).join(" · ");
}

/**
 * The same promo for the printed proposal (PDF): the struck regular total and one line with the promo
 * rate and its deadline, so the price lines at the regular rate add up to what the client pays.
 */
export function offerPrintNote(offer: ClientOffer | null, baseTotal: number): { was: string; note: string } | null {
  if (!offer?.active || !(offer.discount > 0)) return null;
  const until = untilText(offer.ends_at, offer.days_from_send);
  const rates = offer.promo_per_sqft && offer.base_per_sqft ? `${rate(offer.promo_per_sqft)} instead of ${rate(offer.base_per_sqft)}` : "";
  const parts = [`Promo price${rates ? ` ${rates}` : ""}${until ? ` ${until}` : ""}`, `You save ${usd(offer.discount)}`];
  return { was: usd(baseTotal), note: `${parts.join(". ")}.` };
}

function OptionCard({ option }: { option: ClientOption }) {
  const until = option.promo_active ? untilText(option.ends_at, option.days_from_send) : "";
  return (
    <div className={`pob-option${option.current ? " is-current" : ""}`}>
      <div className="pob-option-head">
        <b>{option.label}</b>
        {option.current ? <span className="pob-badge">Viewing</span> : null}
      </div>
      {option.film || option.area_sqft ? <p className="pob-film">{filmLine(option.film, option.area_sqft)}</p> : null}
      {option.base_per_sqft ? (
        <p className="pob-rate">
          {option.promo_active && option.promo_per_sqft ? (
            <>
              <s>{rate(option.base_per_sqft)}</s> <strong>{rate(option.promo_per_sqft)}</strong>
            </>
          ) : (
            <strong>{rate(option.base_per_sqft)}</strong>
          )}
        </p>
      ) : null}
      <div className="pob-sum">
        {option.promo_active && option.base_total > option.total ? <s>{usd(option.base_total)}</s> : null}
        <strong>{usd(option.total)}</strong>
      </div>
      {until ? <p className="pob-until">Promo price {until}</p> : null}
      {option.includes ? <p className="pob-includes">Includes: {option.includes}</p> : null}
      {option.current ? null : (
        <a className="pob-open" href={`/proposal/${encodeURIComponent(option.token)}`}>
          View this option →
        </a>
      )}
    </div>
  );
}

export function ProposalOfferBlock({ offer, options }: { offer: ClientOffer | null; options: ClientOption[] }) {
  const sideBySide = options.length >= 2;
  const promoUntil = offer?.active && offer.discount > 0 ? untilText(offer.ends_at, offer.days_from_send) : "";
  if (!sideBySide && !offer) return null;
  return (
    <div className="pob" data-proposal-offer>
      {sideBySide ? (
        <>
          <div className="pob-title">Your options</div>
          <div className="pob-options">
            {options.map((option) => (
              <OptionCard key={option.token} option={option} />
            ))}
          </div>
          <p className="pob-note">Same measurement for every option. Pick one and approve it on its page.</p>
        </>
      ) : offer ? (
        <div className="pob-single">
          {offer.film || offer.area_sqft ? <p className="pob-film">{filmLine(offer.film, offer.area_sqft)}</p> : null}
          {offer.base_per_sqft ? (
            <p className="pob-rate">
              {offer.active && offer.promo_per_sqft ? (
                <>
                  <s>{rate(offer.base_per_sqft)}</s> <strong>{rate(offer.promo_per_sqft)}</strong>
                </>
              ) : (
                <strong>{rate(offer.base_per_sqft)}</strong>
              )}
            </p>
          ) : null}
          {offer.active && offer.discount > 0 ? (
            <p className="pob-sum">
              <s>{usd(offer.base_total)}</s> <strong>You save {usd(offer.discount)}</strong>
            </p>
          ) : null}
          {promoUntil ? <p className="pob-until">Promo price {promoUntil}</p> : null}
          {offer.includes ? <p className="pob-includes">Includes: {offer.includes}</p> : null}
        </div>
      ) : null}
      {offer?.expired ? <p className="pob-until">The promo price has ended. The price shown is the regular price.</p> : null}
      {offer?.video ? (
        <figure className="pob-video">
          <video controls playsInline preload="none" poster={offer.video.poster} src={offer.video.src} aria-label={offer.video.title} />
          <figcaption>{offer.video.title}</figcaption>
        </figure>
      ) : null}
    </div>
  );
}
