import test from "node:test";
import assert from "node:assert/strict";
import { availableDeposits } from "./available-deposits";
test("cash available preserves negative balances, omits credit limits and refuses partial balances",()=>{
  const one={type:"depository", available:-1013.97, needsLogin:false};
  const accounts=[one,{...one,available:105.28},{...one,available:-126.24},{...one,type:"credit",available:9999}];
  assert.equal(availableDeposits(accounts),-1034.93);
  assert.equal(availableDeposits([...accounts,{...one,available:null}]),null);
  assert.equal(availableDeposits([{...one,needsLogin:true}]),null);
  assert.equal(availableDeposits([]),null);
});
