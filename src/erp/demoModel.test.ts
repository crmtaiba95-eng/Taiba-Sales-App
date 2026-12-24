import assert from 'node:assert/strict';
import test from 'node:test';
import {allowedTransitions,createDraft,csvCell,demoOrders,moveOrder,realized,summary} from './demoModel.ts';
test('revenue counts delivered liters, not requested liters or quotes',()=>{let s=summary(demoOrders);assert.equal(s.revenue,2583000);assert.equal(s.receivable,508000);assert.equal(realized(demoOrders[0]),0);assert.equal(s.deliveredLiters,20900)});
test('terminal statuses are immutable in the preview',()=>{assert.deepEqual(allowedTransitions.delivered,[]);assert.throws(()=>moveOrder(demoOrders[3],'draft'))});
test('reject skipping review',()=>assert.throws(()=>moveOrder(demoOrders[0],'delivered',12000)));
test('delivery checks actual quantity',()=>{assert.throws(()=>moveOrder(demoOrders[1],'delivered',4001));assert.throws(()=>moveOrder(demoOrders[1],'delivered',0));assert.equal(moveOrder(demoOrders[1],'delivered',3900).deliveredLiters,3900)});
test('new wholesale drafts validate quantity and known fuel',()=>{assert.throws(()=>createDraft({client:'',city:'دمشق',fuel:'مازوت',liters:20},'X'));assert.equal(createDraft({client:'عميل تجريبي',city:'دمشق',fuel:'مازوت',liters:1000},'X').status,'draft')});
test('csv formula-like cells are escaped',()=>assert.equal(csvCell('=1+1'),'"\'=1+1"'));
