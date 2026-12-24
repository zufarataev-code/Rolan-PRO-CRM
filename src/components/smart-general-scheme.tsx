"use client";

import { useId, useState } from "react";

import { localized, type ProposalLanguage } from "@/features/proposals/service-showcase";
import { SMART_SCHEME_TEXT, smartSchemeParts, type SmartOverview } from "@/features/proposals/smart-overview";
import { SMART_DEMO_ROOMS } from "@/features/proposals/smart-story";

/**
 * Общая схема подключения на примере одного офиса (Owner, 2026-12-21). Видна клиенту сразу, пока размеры
 * скрыты: пульт, настенный выключатель, блок питания в потолочном пространстве, вольтаж, голос и общая
 * площадь. Стекло — настоящая фотография офиса из этого же КП; над ней разрез потолка с блоком и кабелями.
 * Размеров, числа стёкол и подробного чертежа здесь нет: они открываются после согласования.
 */

const OFFICE = SMART_DEMO_ROOMS.find((room) => room.key === "office") ?? SMART_DEMO_ROOMS[0];

/** Верх трёх стёкол офиса на фото (координаты сцены 1000 × 795, фото начинается с y = 170). */
const PANES = [300, 595, 800];
const GLASS_TOP = 199;

const INK = "#1f2526";
const COPPER = "#b86b35";

/** Метки на сцене: номер части и где она стоит, в процентах сцены. */
const MARKS: Record<string, { left: number; top: number; side?: "left" | "right" }> = {
  power: { left: 21.4, top: 4.4 },
  film: { left: 36, top: 52 },
  switch: { left: 95.3, top: 52.5, side: "left" },
  remote: { left: 5.4, top: 52.5 },
  voice: { left: 36, top: 92 },
};

function Cable({ d, live, thin = false }: { d: string; live: boolean; thin?: boolean }) {
  return (
    <>
      <path d={d} fill="none" stroke="#2a2f30" strokeWidth={thin ? 5 : 7} strokeLinecap="round" strokeLinejoin="round" />
      <path d={d} fill="none" stroke={COPPER} strokeWidth={thin ? 2.4 : 3.4} strokeLinecap="round" strokeLinejoin="round" opacity={live ? 1 : 0.45} />
    </>
  );
}

function Radio({ d }: { d: string }) {
  return (
    <>
      <path d={d} fill="none" stroke="#ffffff" strokeOpacity=".85" strokeWidth="6" strokeLinecap="round" />
      <path d={d} fill="none" stroke={INK} strokeWidth="2.4" strokeDasharray="3 8" strokeLinecap="round" />
    </>
  );
}

function Scene({ overview, on }: { overview: SmartOverview; on: boolean }) {
  const id = `sgs${useId().replace(/\W/g, "")}`;
  const url = (name: string) => `url(#${id}-${name})`;
  const multi = overview.mode === "multi";
  const wifi = overview.control === "wifi";

  return (
    <svg className="sgs-svg" viewBox="0 0 1000 795" aria-hidden="true" data-scheme-mode={overview.mode} data-scheme-control={overview.control}>
      <defs>
        <linearGradient id={`${id}-slab`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="30">
          <stop offset="0" stopColor="#a9a8a5" />
          <stop offset="1" stopColor="#8d8c89" />
        </linearGradient>
        <linearGradient id={`${id}-void`} gradientUnits="userSpaceOnUse" x1="0" y1="30" x2="0" y2="148">
          <stop offset="0" stopColor="#c9c8c5" />
          <stop offset=".25" stopColor="#dedddb" />
          <stop offset="1" stopColor="#ecebe9" />
        </linearGradient>
        <linearGradient id={`${id}-metal`} gradientUnits="userSpaceOnUse" x1="0" y1="60" x2="0" y2="126">
          <stop offset="0" stopColor="#f4f5f5" />
          <stop offset=".45" stopColor="#c3c7c9" />
          <stop offset="1" stopColor="#8f9598" />
        </linearGradient>
        <linearGradient id={`${id}-board`} gradientUnits="userSpaceOnUse" x1="0" y1="149" x2="0" y2="170">
          <stop offset="0" stopColor="#f7f6f3" />
          <stop offset="1" stopColor="#d9d6d0" />
        </linearGradient>
        <linearGradient id={`${id}-plate`} gradientUnits="userSpaceOnUse" x1="926" y1="436" x2="978" y2="500">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#dfe1e1" />
        </linearGradient>
        <linearGradient id={`${id}-remote`} gradientUnits="userSpaceOnUse" x1="39" y1="0" x2="69" y2="0">
          <stop offset="0" stopColor="#4a5052" />
          <stop offset=".35" stopColor="#2b3031" />
          <stop offset="1" stopColor="#171a1b" />
        </linearGradient>
      </defs>

      {/* Потолок в разрезе: плита, подвесы, профиль и гипсокартон */}
      <rect x="0" y="0" width="1000" height="30" fill={url("slab")} />
      {[60, 148, 262, 341, 447, 552, 633, 744, 838, 931].map((x, index) => (
        <ellipse key={x} cx={x} cy={9 + (index % 3) * 6} rx={3 + (index % 2) * 2} ry="2" fill="#77767380" />
      ))}
      <rect x="0" y="30" width="1000" height="118" fill={url("void")} />
      <rect x="0" y="30" width="1000" height="7" fill="#00000022" />
      {[112, 428, 690, 905].map((x) => (
        <g key={x}>
          <rect x={x} y="30" width="2.4" height="110" fill="#8b9093" />
          <rect x={x - 6} y="30" width="14.4" height="5" rx="1" fill="#6f7578" />
        </g>
      ))}
      <rect x="0" y="138" width="1000" height="11" fill="#aab0b2" />
      <rect x="0" y="138" width="1000" height="3" fill="#d8dbdc" />
      <rect x="0" y="149" width="1000" height="21" fill={url("board")} />
      <rect x="0" y="169" width="1000" height="5" fill="#00000026" />

      {/* Питание от сети */}
      <path d="M0 96 H196" stroke="#5c6265" strokeWidth="13" />
      <path d="M0 96 H196" stroke="#a5abae" strokeWidth="9" strokeDasharray="5 2" />

      {/* Блок питания */}
      <g>
        <rect x="199" y="66" width="176" height="66" rx="5" fill="#00000030" />
        <rect x="194" y="60" width="176" height="66" rx="5" fill={url("metal")} stroke="#6f7578" strokeWidth="1.2" />
        {Array.from({ length: 6 }, (_, index) => (
          <rect key={index} x={318 + index * 7} y="72" width="3" height="42" rx="1.5" fill="#5f6568" />
        ))}
        <rect x="236" y="74" width="72" height="38" rx="3" fill="#ffffff" stroke="#aeb3b5" />
        <rect x="243" y="82" width="44" height="4" rx="2" fill={INK} />
        <rect x="243" y="91" width="56" height="3" rx="1.5" fill="#8b9295" />
        <rect x="243" y="99" width="34" height="3" rx="1.5" fill="#8b9295" />
        <circle cx="300" cy="104" r="3.4" fill={on ? "#e2602c" : "#b9bec0"} />
        <rect x="190" y="86" width="9" height="20" rx="2" fill="#4b5153" />
        <rect x="366" y="78" width="9" height="36" rx="2" fill="#4b5153" />
      </g>

      {/* Кабели к стеклу: одна линия на помещение или своя на каждую зону */}
      {multi
        ? PANES.map((x, index) => (
            // Первая зона стоит под блоком: её кабель выходит снизу.
            <Cable key={x} thin live={on} d={index === 0 ? `M${x} 128 V${GLASS_TOP}` : `M374 ${index === 1 ? 108 : 96} H${x} V${GLASS_TOP}`} />
          ))
        : (
          <>
            <Cable live={on} d={`M374 102 H${PANES[2]} V${GLASS_TOP}`} />
            <Cable live={on} d={`M${PANES[1]} 102 V${GLASS_TOP}`} />
            <Cable live={on} d={`M${PANES[0]} 128 V${GLASS_TOP}`} />
            <circle cx={PANES[1]} cy="102" r="6" fill={INK} />
          </>
        )}
      {PANES.map((x) => (
        <g key={x}>
          <rect x={x - 13} y={GLASS_TOP - 4} width="26" height="9" rx="2" fill={COPPER} stroke="#2a2f30" strokeWidth="1.2" />
        </g>
      ))}

      {/* Выключатель и голос — только когда выключатель есть в КП отдельной строкой */}
      {overview.wallSwitch ? (
        <g data-scheme-switch>
          {/* Линия к настенному выключателю */}
          <path d="M374 84 H953 V436" fill="none" stroke="#ffffff" strokeOpacity=".7" strokeWidth="5" strokeLinejoin="round" />
          <path d="M374 84 H953 V436" fill="none" stroke="#3c4345" strokeWidth="2.4" strokeLinejoin="round" />

          {/* Выключатель */}
          <g>
            <rect x="929" y="440" width="52" height="64" rx="6" fill="#00000030" />
            <rect x="926" y="436" width="52" height="64" rx="6" fill={url("plate")} stroke="#b9bdbe" />
            <rect x="934" y="445" width="36" height="46" rx="3" fill="#fbfbfa" stroke="#c9cdce" />
            <circle cx="952" cy="482" r="2.6" fill={on ? "#e2602c" : "#aeb3b5"} />
            {wifi ? (
              <g fill="none" stroke={INK} strokeWidth="2.6" strokeLinecap="round">
                <path d="M942 460 a14 14 0 0 1 20 0" />
                <path d="M946.5 465.5 a8 8 0 0 1 11 0" />
                <circle cx="952" cy="470" r="1.4" fill={INK} />
              </g>
            ) : null}
          </g>

          {/* Голос: сигнал идёт к выключателю */}
          <Radio d="M372 732 H600 C780 732 930 690 952 512" />
        </g>
      ) : null}

      {/* Пульт и его радиосигнал к блоку */}
      <Radio d="M54 428 C54 300 92 190 222 134" />
      <g>
        <rect x="42" y="440" width="30" height="86" rx="9" fill="#00000030" />
        <rect x="39" y="436" width="30" height="86" rx="9" fill={url("remote")} />
        <circle cx="54" cy="455" r="7.5" fill="#e9ebeb" />
        <path d="M54 451 v4" stroke={INK} strokeWidth="1.8" strokeLinecap="round" />
        {[474, 487, 500].map((y) => (
          <rect key={y} x="47" y={y} width="14" height="6" rx="3" fill="#7b8386" />
        ))}
      </g>
    </svg>
  );
}

export function SmartGeneralScheme({
  overview,
  language,
  interactive = true,
}: {
  overview: SmartOverview;
  language: ProposalLanguage;
  /** В PDF кнопки нет: стекло показано с включённым питанием. */
  interactive?: boolean;
}) {
  const t = (text: { en: string; ru: string }) => localized(text, language);
  const [on, setOn] = useState(true);
  const parts = smartSchemeParts(overview);
  const ru = language === "ru";
  const sqft = overview.sqft.toLocaleString("en-US", { maximumFractionDigits: 1 });
  const rooms = ru ? `помещений: ${overview.rooms}` : `${overview.rooms} ${overview.rooms === 1 ? "room" : "rooms"}`;

  return (
    <div className="sgs" data-smart-general-scheme>
      <div className="sgs-head">
        <div>
          <span className="sgs-kicker">{t(SMART_SCHEME_TEXT.kicker)}</span>
          <h3>{t(overview.place === "office" ? SMART_SCHEME_TEXT.titleOffice : SMART_SCHEME_TEXT.titleRoom)}</h3>
        </div>
        <p className="sgs-total">
          <strong>{sqft} {ru ? "кв. фут" : "sq ft"}</strong>
          <span>{t(SMART_SCHEME_TEXT.total)} · {rooms}</span>
        </p>
      </div>

      <div className="sgs-scene">
        <img className="sgs-photo" src={on ? OFFICE.on : OFFICE.off} alt={t(on ? SMART_SCHEME_TEXT.on : SMART_SCHEME_TEXT.off)} />
        <Scene overview={overview} on={on} />
        <span className="sgs-ceiling">{t(SMART_SCHEME_TEXT.ceiling)}</span>
        <span className="sgs-volts">110–120V</span>
        {parts.map((part, index) => {
          const mark = MARKS[part.key];
          return (
            <span
              key={part.key}
              className={`sgs-mark${mark.side === "left" ? " is-left" : ""}`}
              style={mark.side === "left" ? { right: `${100 - mark.left}%`, top: `${mark.top}%` } : { left: `${mark.left}%`, top: `${mark.top}%` }}
            >
              <b>{index + 1}</b>
              <i>{part.key === "voice" ? t(SMART_SCHEME_TEXT.phrase) : t(part.title)}</i>
            </span>
          );
        })}
      </div>

      {interactive ? (
        <div className="sgs-bar">
          <span role="status">{t(on ? SMART_SCHEME_TEXT.on : SMART_SCHEME_TEXT.off)}</span>
          <button type="button" aria-pressed={on} onClick={() => setOn((value) => !value)}>
            {on ? (ru ? "Выключить" : "Switch off") : ru ? "Включить" : "Switch on"}
          </button>
        </div>
      ) : null}

      <ol className="sgs-parts">
        {parts.map((part, index) => (
          <li key={part.key}>
            <b>{index + 1}</b>
            <div>
              <strong>{t(part.title)}</strong>
              <span>{t(part.text)}</span>
            </div>
          </li>
        ))}
      </ol>
      <p className="sgs-note">{t(SMART_SCHEME_TEXT.note)}</p>
    </div>
  );
}
