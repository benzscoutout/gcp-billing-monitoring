export const QUOTA_PROJECT = process.env.QUOTA_PROJECT || 'scoutout-billing-monitor';
export const DEFAULT_FX_USD_TO_THB = 34.72;

export const BILLING_ACCOUNTS = [
  {
    id: '01F02A-15DF13-588D17',
    name: 'PhoneNow',
    currency: 'USD',
    exportProject: 'phonenow-prod',
    dataset: 'billing_export',
    monthlyBudget: 3500,
  },
  {
    id: '01B626-51FF58-C625F8',
    name: 'Phonenow-Incover',
    currency: 'THB',
    exportProject: 'phonesure-fix-prod',
    dataset: 'billing_export',
    monthlyBudget: 30000,
  },
  {
    id: '018BC6-ABC592-05B7FA',
    name: 'ScoutOut MVP Billing',
    currency: 'USD',
    exportProject: 'scoutout-mang-prod',
    dataset: 'billing_export',
    monthlyBudget: 500,
  },
  {
    id: '011C29-A633B9-8DEEFC',
    name: 'Firebase Payment',
    currency: 'THB',
    exportProject: 'gsb-project-prod',
    dataset: 'billing_export',
    monthlyBudget: 3000,
  },
  {
    id: '016442-A8A901-DB2FDE',
    name: 'ScoutOut-CPF',
    currency: 'THB',
    exportProject: 'cpf-chatbot-prod',
    dataset: 'billing_export',
    monthlyBudget: 2500,
  },
  {
    id: '01748A-BC7EAA-C9722D',
    name: 'hr9 project',
    currency: 'THB',
    exportProject: 'hr9-v2-test',
    dataset: 'billing_export',
    monthlyBudget: 3500,
  },
  {
    id: '01A37E-F0689D-564090',
    name: 'ScoutOut Partners Project',
    currency: 'THB',
    exportProject: 'reeracoen-test',
    dataset: 'billing_export',
    monthlyBudget: 2000,
  },
  {
    id: '01E22D-9B80F4-36865D',
    name: 'ScoutOut-Reeracoen',
    currency: 'THB',
    exportProject: 'reeracoen-prod',
    dataset: 'billing_export',
    monthlyBudget: 1500,
  },
  {
    id: '0167FF-EA372B-E4ACDD',
    name: 'ScoutOut-CRC-Projects',
    currency: 'THB',
    exportProject: 'crc-recruit',
    dataset: 'billing_export',
    monthlyBudget: 1000,
  },
  {
    id: '015E33-392022-DB419D',
    name: 'ScoutOut-Main',
    currency: 'USD',
    exportProject: 'scoutout-domain-host',
    dataset: 'billing_export',
    monthlyBudget: 50,
  },
  {
    id: '01CA27-071FEF-A90B65',
    name: 'ScoutOut-JobNOW',
    currency: 'USD',
    exportProject: 'scoutout-jobnow-chatbot-spdhxm',
    dataset: 'billing_export',
    monthlyBudget: 50,
  },
  {
    id: '015983-2A53C5-DBFD60',
    name: 'ScoutOut Talent Search',
    currency: 'THB',
    exportProject: 'scoutout-talent-search',
    dataset: 'billing_export',
    monthlyBudget: 1000,
  },
];

export const BILLING_ACCOUNT_MAP = Object.fromEntries(
  BILLING_ACCOUNTS.map((a) => [a.id, a])
);
