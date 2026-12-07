import { readFileSync } from 'node:fs';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';

const projectId = 'demo-platform-v3';
let env;
const market = { countryCode: 'BD', serviceCode: 'RIDE', areaId: 'DHAKA-NORTH' };

before(async () => {
  env = await initializeTestEnvironment({
    projectId,
    firestore: { rules: readFileSync(new URL('./firestore.rules', import.meta.url), 'utf8') }
  });
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, 'platformV3Markets/BD_RIDE_DHAKA_NORTH'), { ...market, status: 'active' });
    await setDoc(doc(db, 'platformV3AdminPrincipals/scoped-admin'), {
      role: 'service_admin', status: 'active', scopes: [market]
    });
    await setDoc(doc(db, 'platformV3AdminPrincipals/global-admin'), {
      role: 'super_admin', status: 'active', scopes: []
    });
    await setDoc(doc(db, 'platformV3WalletAccounts/wallet-owner'), {
      ownerUid: 'customer-1', currency: 'BDT', market
    });
    await setDoc(doc(db, 'platformV3WalletAccounts/wallet-other'), {
      ownerUid: 'customer-2', currency: 'BDT', market
    });
    await setDoc(doc(db, 'platformV3Providers/provider-1'), {
      uid: 'provider-1', providerType: 'bike_driver', status: 'approved', market
    });
    await setDoc(doc(db, 'platformV3LedgerTransactions/settlement-1'), {
      market, currency: 'BDT', entries: []
    });
  });
});

after(async () => { await env.cleanup(); });

test('only signed-in users can read active V3 market definitions', async () => {
  const db = env.authenticatedContext('customer-1').firestore();
  await assertSucceeds(getDoc(doc(db, 'platformV3Markets/BD_RIDE_DHAKA_NORTH')));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'platformV3Markets/BD_RIDE_DHAKA_NORTH')));
});

test('provider can submit only a pending profile and cannot self-assign verified market', async () => {
  const db = env.authenticatedContext('new-provider').firestore();
  await assertSucceeds(setDoc(doc(db, 'platformV3Providers/new-provider'), {
    uid: 'new-provider', providerType: 'bike_driver', status: 'pending',
    displayName: 'Test Provider', createdAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(db, 'platformV3Providers/forged-provider'), {
    uid: 'new-provider', providerType: 'bike_driver', status: 'approved',
    displayName: 'Forged', createdAt: serverTimestamp(), market
  }));
  await assertFails(updateDoc(doc(db, 'platformV3Providers/new-provider'), { status: 'approved' }));
});

test('wallet is private to owner or properly scoped admin', async () => {
  await assertSucceeds(getDoc(doc(env.authenticatedContext('customer-1').firestore(), 'platformV3WalletAccounts/wallet-owner')));
  await assertFails(getDoc(doc(env.authenticatedContext('customer-1').firestore(), 'platformV3WalletAccounts/wallet-other')));
  await assertSucceeds(getDoc(doc(env.authenticatedContext('scoped-admin').firestore(), 'platformV3WalletAccounts/wallet-owner')));
});

test('ledger is immutable to clients and readable only by scoped admin or Super Admin', async () => {
  await assertFails(setDoc(doc(env.authenticatedContext('customer-1').firestore(), 'platformV3LedgerTransactions/fake'), {
    market, currency: 'BDT', entries: []
  }));
  await assertFails(getDoc(doc(env.authenticatedContext('customer-1').firestore(), 'platformV3LedgerTransactions/settlement-1')));
  await assertSucceeds(getDoc(doc(env.authenticatedContext('scoped-admin').firestore(), 'platformV3LedgerTransactions/settlement-1')));
  await assertSucceeds(getDoc(doc(env.authenticatedContext('global-admin').firestore(), 'platformV3LedgerTransactions/settlement-1')));
});

test('deposit and payout requests cannot be edited by clients or submitted for another wallet', async () => {
  const db = env.authenticatedContext('customer-1').firestore();
  const request = {
    ownerUid: 'customer-1', walletAccountId: 'wallet-owner', amountMinor: 5000,
    currency: 'BDT', status: 'requested', createdAt: serverTimestamp()
  };
  await assertSucceeds(setDoc(doc(db, 'platformV3DepositRequests/deposit-1'), request));
  await assertFails(updateDoc(doc(db, 'platformV3DepositRequests/deposit-1'), { status: 'approved' }));
  await assertFails(setDoc(doc(db, 'platformV3PayoutRequests/payout-1'), {
    ...request, walletAccountId: 'wallet-other'
  }));
  await assertFails(updateDoc(doc(db, 'platformV3WalletAccounts/wallet-owner'), { balanceMinor: 999999 }));
});
