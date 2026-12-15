"use client";

import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { TIP_PRESETS, installerTipAmount, type TipChoice, type TipFamily } from "@/features/installer-pay/tips";
import { calculateSuggestedDeposit } from "@/features/payments/policy";

const FAMILIES: Array<{ id: TipFamily; title: string; check: string }> = [
  { id: "sun_decorative", title: "Солнце и декоративная", check: "чек от $600" },
  { id: "protective", title: "Защитная", check: "чек от $1 000" },
  { id: "smart", title: "Смарт", check: "чек от $2 500" },
];

/** Owner preview of installer tips and the California deposit ceiling. Nothing is sent to a client. */
export default function PayRulesPage() {
  const [family, setFamily] = useState<TipFamily>("sun_decorative");
  const [choice, setChoice] = useState<TipChoice>("preset");
  const [custom, setCustom] = useState("90");
  const [percent, setPercent] = useState("10");
  const [cap, setCap] = useState("1000");
  const preset = TIP_PRESETS[family];
  const tip = installerTipAmount(choice, family, Number(custom));
  const sample = 8000;
  const deposit = useMemo(
    () => calculateSuggestedDeposit(sample, "residential", { percent: Number(percent), capUsd: Number(cap) }),
    [percent, cap],
  );

  return (
    <main className="rp-crm-content grid gap-4 p-4">
      <h1 className="rp-screen-title">Чаевые и аванс</h1>
      <Card>
        <CardContent className="grid gap-3 p-4">
          <h2 className="font-semibold">Чаевые монтажнику, 100%</h2>
          <p className="text-muted-foreground text-sm">Кнопки зависят от плёнки. Своя сумма или «Без чаевых». Клиенту ничего не уходит.</p>
          <div className="flex flex-wrap gap-2">
            {FAMILIES.map((item) => (
              <Button key={item.id} type="button" variant={family === item.id ? "default" : "outline"} onClick={() => { setFamily(item.id); setChoice("preset"); }}>
                {item.title}
              </Button>
            ))}
          </div>
          <p className="text-sm">{preset ? `${FAMILIES.find((item) => item.id === family)?.check}. По умолчанию $${preset.defaultAmount}.` : null}</p>
          <div className="flex flex-wrap gap-2">
            {preset.amounts.map((amount) => (
              <Button key={amount} type="button" variant={choice === "preset" && amount === preset.defaultAmount ? "default" : "outline"} onClick={() => setChoice("preset")}>
                ${amount}
              </Button>
            ))}
            <Button type="button" variant={choice === "none" ? "default" : "outline"} onClick={() => setChoice("none")}>Без чаевых</Button>
          </div>
          <label className="grid max-w-xs gap-1 text-sm">
            Своя сумма
            <input className="bg-card h-11 rounded-md border px-3 text-base" inputMode="decimal" value={custom} onChange={(event) => { setCustom(event.target.value); setChoice("custom"); }} />
          </label>
          <p className="text-lg font-semibold">Монтажнику: ${tip.toFixed(2)}</p>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="grid gap-3 p-4">
          <h2 className="font-semibold">Аванс, Калифорния</h2>
          <p className="text-muted-foreground text-sm">Для домашнего ремонта аванс — меньшее из 10% и $1 000. Правило компании может быть ниже, выше закона не поднимается.</p>
          <div className="flex flex-wrap gap-3">
            <label className="grid gap-1 text-sm">Процент
              <input className="bg-card h-11 w-28 rounded-md border px-3 text-base" inputMode="decimal" value={percent} onChange={(event) => setPercent(event.target.value)} />
            </label>
            <label className="grid gap-1 text-sm">Потолок, $
              <input className="bg-card h-11 w-32 rounded-md border px-3 text-base" inputMode="decimal" value={cap} onChange={(event) => setCap(event.target.value)} />
            </label>
          </div>
          <p className="text-lg font-semibold">На чеке ${sample.toLocaleString("en-US")}: аванс ${deposit.toFixed(2)}</p>
        </CardContent>
      </Card>
    </main>
  );
}
