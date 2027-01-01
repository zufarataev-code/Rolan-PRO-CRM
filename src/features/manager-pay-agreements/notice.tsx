"use client";
import {useEffect,useState} from "react";
import Link from "next/link";

export function AgreementNotice({role}:{role:"owner"|"manager"}) {
  const [pending,setPending]=useState(0);
  useEffect(()=>{
    let alive=true;
    const load=()=>fetch("/api/v1/crm-ui/pay-agreements?summary=1",{cache:"no-store",credentials:"same-origin"})
      .then(r=>r.ok?r.json():null).then(v=>{if(alive)setPending(Number(v?.data?.pending)||0);}).catch(()=>{});
    load();
    window.addEventListener("rp-pay-agreement-changed",load);
    const timer=window.setInterval(load,60000);
    return ()=>{alive=false;clearInterval(timer);window.removeEventListener("rp-pay-agreement-changed",load);};
  },[]);
  if (!pending) return null;
  return <Link href="/crm/pay-agreements" className="rounded-full bg-amber-300 px-2 py-1 text-xs font-semibold text-black" title={role==="owner"?"Ожидают подписи":"Ознакомиться и подписать"} aria-label={role==="owner"?`Ожидают подписи: ${pending}`:`Условия оплаты: ознакомьтесь и подпишите, ${pending}`}>
    {role==="owner"?"Подписи":"Подписать"} {pending}
  </Link>;
}
