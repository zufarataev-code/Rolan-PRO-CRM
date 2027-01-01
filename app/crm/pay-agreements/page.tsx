"use client";
import {useCallback,useEffect,useState} from "react";
import {useCrmRole} from "@/features/crm-shell/shell";
import {PageHeader} from "@/features/crm-shell/ui";

type Agreement={id:string;subject_id:string;effective_month:string;legal_name:string;jurisdiction:string;relationship:string;document:string;digest:string;owner_signed_name:string;owner_signed_at:string;employee_signed_name:string|null;employee_signed_at:string|null;current_version:boolean};
type Data={agreements:Agreement[];employees:{user_id:string;full_name:string}[];owner:boolean;canSign:boolean};
const format=(d:string)=>new Date(d).toLocaleString("ru-RU",{timeZone:"America/Los_Angeles"})+" PT";
const initial={subjectId:"",effectiveMonth:"2027-01",legalName:"",jurisdiction:"",relationship:"",document:""};
const fields=[["legalName","Полное юридическое имя сотрудника"],["jurisdiction","Страна / регион работы и применимое право"],["relationship","Тип отношений по действующему договору"]] as const;

export default function PayAgreementsPage(){
  const role=useCrmRole();
  const [data,setData]=useState<Data|null>(null);
  const [form,setForm]=useState(initial);
  const [active,setActive]=useState<string|null>(null);
  const [name,setName]=useState("");
  const [password,setPassword]=useState("");
  const [consent,setConsent]=useState(false);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const load=useCallback(async()=>{
    const r=await fetch("/api/v1/crm-ui/pay-agreements",{cache:"no-store",credentials:"same-origin"});
    const body=await r.json();
    if(!r.ok)throw new Error(body.errors?.[0]?.message||"Нет доступа");
    setData(body.data);
  },[]);
  useEffect(()=>{load().catch(e=>setError(String(e.message)));},[load]);
  function select(id:string|null){setActive(id);setConsent(false);setName("");setPassword("");setError("");}
  async function submit(action:"publish"|"sign",agreement?:Agreement){
    if(!consent||busy)return;
    setBusy(true);setError("");
    try{
      const r=await fetch("/api/v1/crm-ui/pay-agreements",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,name,password,consent,...(action==="publish"?form:{id:agreement?.id,digest:agreement?.digest})})});
      const body=await r.json();
      if(!r.ok)throw new Error(body.errors?.[0]?.message||"Не удалось сохранить подпись");
      select(null);if(action==="publish")setForm(initial);await load();
      window.dispatchEvent(new Event("rp-pay-agreement-changed"));
    }catch(e){setError(e instanceof Error?e.message:"Не удалось подписать");}finally{setPassword("");setBusy(false);}
  }
  const control="w-full rounded border bg-transparent p-2";
  function signature(label:string,button:string,onSubmit:()=>void){
    return <div className="grid gap-3 rounded border p-3">
      <p className="font-semibold">{label}</p>
      <label>Полное имя подписанта<input className={control} value={name} onChange={e=>setName(e.target.value)} autoComplete="name"/></label>
      <label>Подтвердите своим паролем<input className={control} type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete="current-password"/></label>
      <label className="flex items-start gap-2"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/><span>Я ознакомился с полной редакцией, согласен на электронную подпись и получение её копии.</span></label>
      <button type="button" className="rounded bg-emerald-600 px-4 py-3 font-semibold text-white disabled:opacity-50" disabled={busy||!name.trim()||!password||!consent} onClick={onSubmit}>{busy?"Сохраняем…":button}</button>
    </div>;
  }
  if(role!=="owner"&&role!=="manager")return <PageHeader title="Раздел недоступен"/>;
  return <div className="grid gap-4">
    <PageHeader title="Условия оплаты"/>
    <section className="rp-crm-surface rounded-xl p-4"><h2 className="text-xl font-bold">Условия оплаты и соглашения</h2><p>Сохраняется точная редакция документа, обе подписи и даты. Подписание само по себе не проводит платежей и не меняет ранее начисленную зарплату.</p></section>
    {error&&<p role="alert" className="rounded bg-red-100 p-3 text-red-900">{error}</p>}
    {!data&&!error&&<p>Загрузка…</p>}
    {data?.owner&&<section className="rp-crm-surface grid gap-3 rounded-xl p-4">
      <h3 className="font-bold">Подготовить и опубликовать соглашение</h3>
      <fieldset disabled={active==="publish"||busy} className="grid gap-3"><label>Сотрудник<select className={control} value={form.subjectId} onChange={e=>{const id=e.target.value;setForm({...form,subjectId:id,legalName:data.employees.find(x=>x.user_id===id)?.full_name||""});select(null);}}><option value="">Выберите менеджера</option>{data.employees.map(x=><option key={x.user_id} value={x.user_id}>{x.full_name}</option>)}</select></label>
      <label>Месяц начала действия<input className={control} type="month" value={form.effectiveMonth} onChange={e=>setForm({...form,effectiveMonth:e.target.value})}/></label>
      {fields.map(([key,label])=><label key={key}>{label}<input className={control} value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})}/></label>)}
      <label>Полный согласованный текст<textarea className={control} rows={12} value={form.document} onChange={e=>setForm({...form,document:e.target.value})}/></label></fieldset>
      <p className="text-sm">Проверьте соответствие юридическим условиям и расчёту зарплаты. После публикации текст недоступен для редактирования. Новые условия оплаты настраиваются отдельно в карточке сотрудника после подписания обеими сторонами.</p>
      {active!=="publish"?<button className="rounded border p-3" disabled={!form.subjectId||!form.legalName||!form.jurisdiction||!form.relationship||form.document.trim().length<100} onClick={()=>select("publish")}>Перейти к подписи владельца</button>:<>{signature("Подпись владельца и публикация в личном кабинете","Подписать и опубликовать",()=>submit("publish"))}<button className="rounded border p-2" onClick={()=>select(null)}>Вернуться к правкам</button></>}
    </section>}
    {!data?.agreements.length&&data&&<p className="rp-crm-surface rounded p-4">Опубликованных соглашений пока нет.</p>}
    {data?.agreements.map(a=><article key={a.id} className="rp-crm-surface grid gap-3 rounded-xl p-4">
      <header className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">{a.legal_name} · с {a.effective_month}</h3><span className={a.employee_signed_at?"rounded bg-emerald-100 px-2 py-1 text-emerald-900":"rounded bg-amber-100 px-2 py-1 text-amber-950"}>{a.employee_signed_at?"Подписано обеими сторонами":a.current_version?"Ожидает подписи сотрудника":"Заменено новой редакцией"}</span></header>
      <p>{a.jurisdiction} · {a.relationship}</p>
      <pre className="whitespace-pre-wrap break-words rounded border p-3 font-sans text-sm">{a.document}</pre>
      <p className="text-sm">Владелец: {a.owner_signed_name} · {format(a.owner_signed_at)}</p>
      {a.employee_signed_at&&<p className="text-sm">Сотрудник: {a.employee_signed_name} · {format(a.employee_signed_at)}</p>}
      <p className="break-all text-xs">SHA-256: {a.digest}</p>
      <button className="rounded border p-2" type="button" onClick={()=>{
        const copy=[a.legal_name,a.effective_month,a.jurisdiction,a.relationship,a.document,`Владелец: ${a.owner_signed_name} ${format(a.owner_signed_at)}`,a.employee_signed_at?`Сотрудник: ${a.employee_signed_name} ${format(a.employee_signed_at)}`:"Сотрудник: не подписано",`SHA-256: ${a.digest}`].join("\n\n");
        const url=URL.createObjectURL(new Blob([copy],{type:"text/plain;charset=utf-8"}));const link=document.createElement("a");link.href=url;link.download=`ROLANPRO-Agreement-${a.effective_month}-${a.id}.txt`;link.click();URL.revokeObjectURL(url);
      }}>Скачать копию</button>
      {!data.owner&&data.canSign&&a.current_version&&!a.employee_signed_at&&(active===a.id?signature("Подпись сотрудника","Согласен, подписать",()=>submit("sign",a)):<button type="button" className="rounded bg-emerald-600 p-3 font-semibold text-white" onClick={()=>select(a.id)}>Ознакомиться и подписать</button>)}
    </article>)}
  </div>;
}
