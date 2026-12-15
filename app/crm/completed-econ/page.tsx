"use client";

import { useMemo, useState } from "react";

import { Card, CardContent } from "@/components/ui/card";
import { costBreakdown, filmShortage, preTaxMargin, priceNeedsOwnerApproval, shortagePurchaseDraft, windowFilmSqft } from "@/features/projects/completed-economics";

/** A sample completed job. No real client, phone, or address. */
export default function CompletedEconomicsPage() {
  const [price, setPrice] = useState("1800");
  const [filmCost, setFilmCost] = useState("420");
  const [labor, setLabor] = useState("640");
  const [onHand, setOnHand] = useState("10");
  const windows = useMemo(() => windowFilmSqft([{ widthIn: 36, heightIn: 48, qty: 2 }, { widthIn: 24, heightIn: 36, qty: 1 }]), []);
  const costs = costBreakdown([
    { label: "Плёнка", amount: Number(filmCost) },
    { label: "Монтаж", amount: Number(labor) },
  ]);
  const revenue = Number(price) || 0;
  const margin = preTaxMargin(revenue, costs.total);
  const approval = priceNeedsOwnerApproval(revenue, costs.total);
  const short = filmShortage(windows, Number(onHand) || 0);
  const purchase = shortagePurchaseDraft(short, 2.5, false);

  return (
    <main className="rp-crm-content grid gap-4 p-4">
      <h1 className="rp-screen-title">Экономика выполненного проекта</h1>
      <Card>
        <CardContent className="grid gap-2 p-4">
          <h2 className="font-semibold">Пример объекта</h2>
          <p className="text-muted-foreground text-sm">Клиент, услуга и исполнитель — учебный пример. Телефон и адрес не показаны.</p>
          <p className="text-sm">Услуга: солнцезащитная плёнка. Исполнитель: бригада монтажа.</p>
          <p className="text-sm">Окна списывают {windows.toFixed(2)} sqft. На складе {onHand} sqft. Не хватает {short.toFixed(2)} sqft.</p>
          <p className="text-sm">Заявка на закупку не создаётся (выключено). Черновик: {purchase.qtySqft.toFixed(2)} sqft × ${purchase.unitPrice.toFixed(2)} = ${purchase.total.toFixed(2)}.</p>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="grid gap-3 p-4">
          <h2 className="font-semibold">Себестоимость и маржа до налога</h2>
          <label className="grid max-w-xs gap-1 text-sm">Цена клиенту
            <input className="bg-card h-11 rounded-md border px-3 text-base" value={price} onChange={(event) => setPrice(event.target.value)} />
          </label>
          <label className="grid max-w-xs gap-1 text-sm">Плёнка
            <input className="bg-card h-11 rounded-md border px-3 text-base" value={filmCost} onChange={(event) => setFilmCost(event.target.value)} />
          </label>
          <label className="grid max-w-xs gap-1 text-sm">Монтаж
            <input className="bg-card h-11 rounded-md border px-3 text-base" value={labor} onChange={(event) => setLabor(event.target.value)} />
          </label>
          <p className="text-sm">Себестоимость ${costs.total.toFixed(2)}. Маржа {(margin * 100).toFixed(1)}%.</p>
          <p className="font-semibold">{approval ? "Ниже 20%: нужно подтверждение владельца." : "Маржа не ниже 20%."}</p>
        </CardContent>
      </Card>
    </main>
  );
}
