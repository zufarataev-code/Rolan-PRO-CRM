import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const html=readFileSync('private/legacy/rolanpro-crm-cloud.html','utf8');
const override=readFileSync('private/legacy/production-stages.js','utf8');
const source=html.slice(html.indexOf('function financeBankAccountPickerHtml()'),html.indexOf('function financeOpenTransactionModal()'));
const account='1d67a3c2-bbf5-45a0-9801-84c6e285a098';
function fixture(role='owner',env='production') {
  const select:any={value:'',disabled:true,options:[],appendChild(x:any){this.options.push(x)}};
  const open={disabled:true}, save={disabled:false},info={textContent:''}; const calls:any[]=[];
  const elements:any={'fin-bank-account':select,'fin-bank-open':open,'fin-manual-save':save,'fin-bank-picker-info':info};
  const ctx:any=vm.createContext({ROLANPRO_CLOUD:true,currentUser:()=>({role}),document:{getElementById:(id:string)=>elements[id],createElement:()=>({})},
    fetch:async(url:string,options:any)=>{calls.push({url,options});return {ok:true,json:async()=>({data:{settings:{environment:env},connections:[{connectionId:'real',status:'active'},{connectionId:'dup',repeated:true}],accounts:[{accountId:account,connectionId:'real',institution:'BMO',name:'Business Checking',mask:'8527',type:'depository',currency:'USD'}, {accountId:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',connectionId:'dup',institution:'BMO',name:'Duplicate',type:'depository',currency:'USD'},{accountId:'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',connectionId:'real',institution:'BMO',name:'Loan',type:'loan',currency:'USD'},{accountId:'cccccccc-cccc-cccc-cccc-cccccccccccc',connectionId:'real',institution:'BMO',name:'Foreign currency',type:'depository',currency:'CAD'}]}})}},closeModal:()=>calls.push('close'),crmStay:(path:string)=>calls.push(path),window:{location:{href:''}}});
  vm.runInContext(source,ctx);return {ctx,select,open,save,info,calls};
}
test('owner bank picker reads the one canonical production overview, excludes repeated and unsuitable accounts',async()=>{
  const {ctx,select,open,save,calls}=fixture();assert.match(ctx.financeBankAccountPickerHtml(),/Подключённый банковский счёт/);await ctx.financeLoadConnectedBankAccounts();
  assert.equal(calls.length,1);assert.equal(calls[0].url,'/api/v1/finance/bank/overview?limit=1');assert.equal(calls[0].options.method,undefined);assert.equal(select.options.length,1);assert.equal(select.options[0].value,account);assert.match(select.options[0].textContent,/BMO.*8527/);
  assert.equal(open.disabled,true);assert.equal(save.disabled,false);select.value=account;ctx.financeBankSelectionChanged();assert.equal(open.disabled,false);assert.equal(save.disabled,true);ctx.financeOpenBankAccountOperations();assert.equal(calls.at(-1),`/crm/money?tab=accounts&account=${account}`);assert.equal(calls.at(-2),'close');
  select.value='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';const count=calls.length;ctx.financeOpenBankAccountOperations();assert.equal(calls.length,count);
});
test('manager and sandbox do not expose bank selector or production bank choices',async()=>{
  const m=fixture('manager');assert.equal(m.ctx.financeBankAccountPickerHtml(),'');await m.ctx.financeLoadConnectedBankAccounts();assert.equal(m.calls.length,0);
  const s=fixture('owner','sandbox');await s.ctx.financeLoadConnectedBankAccounts();assert.equal(s.select.options.length,0);assert.equal(s.select.disabled,true);
});
test('both modal paths use the same bank picker and block manual saves when bank selected',()=>{
  for(const text of [html,override]){const start=text.indexOf('function financeOpenTransactionModal()');const end=text.indexOf('function financeSaveTransaction()',start);const modal=text.slice(start,end);assert.match(modal,/financeBankAccountPickerHtml\(\)/);assert.match(modal,/void financeLoadConnectedBankAccounts\(\)/);assert.match(modal,/id="fin-manual-save"/);const save=text.slice(end,end+350);assert.match(save,/fin-bank-account.*value.*не записывайте банковский платёж повторно/);}
});
test('bank tab reuses account filter and all-operation mode, no fallback to another account',()=>{
  const page=readFileSync('app/crm/money/page.tsx','utf8');const bank=readFileSync('components/bank-feeds.tsx','utf8');assert.match(page,/BankFeeds key=\{bankAccount\} embedded initialAccountId=\{bankAccount\}/);assert.match(bank,/initialAccount \? "all" : "review"/);assert.match(bank,/account: initialAccount/);assert.match(bank,/операции других счетов не подставляются/);
});
