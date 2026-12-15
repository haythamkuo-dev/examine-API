import {
  getMerchantToken,
  resolveDepositMerchantTokenKey,
  type CliEnv,
  type DepositChannel,
  joinUrl,
} from '../core/env';
import { generateSign } from '../utils';
import type { CommandRequest } from '../runner';

export type DepositCommonValues = {
  productNo: string;
  merchantRef?: string;
  amount: string;
  currencyCode: string;
  returnUrl: string;
};

export type DepositChannelValues = Record<string, unknown>;

export type DepositFormValues = {
  channel: DepositChannel;
  commonValues: DepositCommonValues;
  channelValues: DepositChannelValues;
};

type Amount = {
  amount: string;
  currency_code: string;
};

type DepositTemplate = {
  product_no: string;
  amount: Amount;
  return_url?: string;
  payment_order?: Record<string, unknown>;
  issue_invoice?: boolean;
  invoice?: Record<string, unknown>;
  checkout_url_type?: string;
};

export type DepositPayload = {
  product_no: string;
  merchant_ref: string;
  amount: Amount;
  return_url?: string;
  payment_order?: Record<string, unknown>;
  issue_invoice?: boolean;
  invoice?: Record<string, unknown>;
  checkout_url_type?: string;
  sign?: string;
};

export type DepositCollectOverride = {
  country_code: string;
  product_detail: string;
  product_name: string;
  shopper_reference: string;
  origin: string;
};

export type DepositRequestOverrides = {
  apiKey?: string;
  baseUrl?: string;
  depositUrl?: string;
  signKey?: string;
  productNo?: string;
  merchantRef?: string;
  amount?: string;
  currencyCode?: string;
  returnUrl?: string;
  collect?: DepositCollectOverride;
};

export type StructuredDepositRequestOverrides = {
  apiKey?: string;
  baseUrl?: string;
  depositUrl?: string;
  signKey?: string;
  commonValues: DepositCommonValues;
  channelValues: DepositChannelValues;
};

const createDepositTemplates = (env: CliEnv): Record<DepositChannel, DepositTemplate> => ({
  southafrica_cards: {
    product_no: env.depositSouthAfricaCardsProductNo,
    amount: { amount: '99.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
  },
  linepay: {
    product_no: 'DEP-LINEPAY_ONLINE-ONLINE-TWD',
    amount: { amount: '100', currency_code: 'TWD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      linepay_online: {
        confirm_url:
          'https://merchant.example.com/linepay/confirm?merchant_ref=M-ORDER-LINEPAY-000001',
        cancel_url:
          'https://merchant.example.com/linepay/cancel?merchant_ref=M-ORDER-LINEPAY-000001',
        packages: [
          {
            id: 'pkg-1',
            name: 'Default Package',
            amount: 100,
            products: [{ id: 'SKU-001', name: 'Sample Item', quantity: 1, price: 100 }],
          },
        ],
      },
    },
  },
  linepay_invoice: {
    product_no: 'DEP-LINEPAY_ONLINE-ONLINE-TWD',
    amount: { amount: '120', currency_code: 'TWD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      linepay_online: {
        confirm_url:
          'https://merchant.example.com/linepay/confirm?merchant_ref=M-ORDER-LINEPAY-INV-000001',
        cancel_url:
          'https://merchant.example.com/linepay/cancel?merchant_ref=M-ORDER-LINEPAY-INV-000001',
        packages: [
          {
            id: 'pkg-1',
            name: 'Default Package',
            amount: 120,
            products: [{ id: 'SKU-001', name: 'Sample Item', quantity: 1, price: 120 }],
          },
        ],
      },
    },
    issue_invoice: true,
    invoice: {
      relate_number: 'INV-20250101-000123',
      print: '0',
      donation: '0',
      tax_type: '1',
      sales_amount: 120,
      inv_type: '07',
      vat: '1',
      customer_email: 'buyer@example.com',
      items: [
        {
          item_seq: 1,
          item_name: 'Sample Item',
          item_count: 1,
          item_word: '件',
          item_price: 120,
          item_amount: 120,
        },
      ],
    },
  },
  inr_upi: {
    product_no: 'DEP-EC-UPI-INR',
    amount: { amount: '100.00', currency_code: 'INR' },
    return_url: env.callbackUrlDeposit,
  },
  bdt_worldpay: {
    product_no: 'DEP-WORLDPAY-bkash-BDT',
    amount: { amount: '100.00', currency_code: 'BDT' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      worldpay: {
        payer_key: 'PAYER-001',
        payer_name: 'Amy',
      },
    },
  },
  co_bank_transfer: {
    product_no: 'DEP-SINGLEPAYMENT-BANKTRANSFERCO-COP',
    amount: { amount: '1000', currency_code: 'COP' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      country_code: 'CO',
      product_detail: 'Single Payment Bank Transfer order for %s',
      singlepayment_banktransferco: {
        shopper_email: 'shopper@example.com',
        bank_name: '1234',
        tax_type: 'COL_CC',
        personal_tax_id: '36570630563',
        origin: 'merchant.example.com',
        shopper_reference: 'CUSTOMER_001',
      },
    },
  },
  co_cash: {
    product_no: 'DEP-SINGLEPAYMENT-CASHCO-COP',
    amount: { amount: '1000', currency_code: 'COP' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      country_code: 'CO',
      product_detail: 'Single Payment CASH order for %s',
      singlepayment_cashco: {
        shopper_email: 'shopper@example.com',
        bank_name: '8323',
        origin: 'merchant.example.com',
        shopper_reference: 'CUSTOMER_001',
      },
    },
  },
  co_nequi: {
    product_no: 'DEP-SINGLEPAYMENT-NEQUICO-COP',
    amount: { amount: '1000', currency_code: 'COP' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      country_code: 'CO',
      product_detail: 'Single Payment NEQUI order for %s',
      singlepayment_nequico: {
        shopper_email: 'shopper@example.com',
        holder_name: 'JW L',
        telephone_number: '575555555555',
        tax_type: 'CC',
        personal_tax_id: '36570630563',
        origin: 'merchant.example.com',
        shopper_reference: 'CUSTOMER_001',
      },
    },
  },
  co_nequi_usd: {
    product_no: 'DEP-FUTUREPAY_COLLECT-CONEQUICO-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {},
    },
  },
  co_nequi_usd2: {
    product_no: 'DEP-SINGLEPAYMENT-NEQUICO-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      country_code: 'CO',
      product_detail: 'Nequico USD test order',
      singlepayment_nequico: {
        shopper_email: 'payer@example.com',
        holder_name: 'Payer Name',
        telephone_number: '573001234567',
        tax_type: 'CC',
        personal_tax_id: '1020870281',
        origin: 'https://merchant.example.com',
        shopper_reference: 'PAYER-001',
      },
    },
  },
  co_pse: {
    product_no: 'DEP-SINGLEPAYMENT-PSECO-COP',
    amount: { amount: '1000', currency_code: 'COP' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      country_code: 'CO',
      product_detail: 'Single Payment PSE order for %s',
      singlepayment_pseco: {
        shopper_email: 'shopper@example.com',
        holder_name: 'JW L',
        telephone_number: '575555555555',
        bank_name: '1001',
        tax_type: 'PPT',
        personal_tax_id: '36570630563',
        origin: 'merchant.example.com',
        shopper_reference: 'CUSTOMER_001',
      },
    },
  },
  co_pse_usd: {
    product_no: 'DEP-SINGLEPAYMENT-PSECO-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      country_code: 'CO',
      product_detail: 'PSE USD test order',
      singlepayment_pseco: {
        shopper_email: 'payer@example.com',
        holder_name: 'Payer Name',
        telephone_number: '573001234567',
        bank_name: '1001',
        tax_type: 'CC',
        personal_tax_id: '36570630563',
        origin: 'https://merchant.example.com',
        shopper_reference: 'PAYER-001',
      },
    },
  },
  skrill_usd: {
    product_no: 'DEP-FUTUREPAY_COLLECT-SKRILL-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {
        shopper_email: 'payer@example.com',
        holder_name: 'Jane Doe',
      },
    },
  },
  affirm_usd: {
    product_no: 'DEP-GENERAL-AFFIRM-USD',
    amount: { amount: '50.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {
        shopper_email: 'payer@example.com',
        holder_name: 'Jane Doe',
      },
    },
  },
  th_rabbit_linepay: {
    product_no: 'DEP-SINGLEPAYMENT-RABBITLINEPAY-THB',
    amount: { amount: '100.00', currency_code: 'THB' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      country_code: 'TH',
      product_detail: 'Single Payment Rabbit LINE Pay order for %s',
      singlepayment_rabbitlinepay: {
        origin: 'merchant.example.com',
        shopper_reference: 'CUSTOMER_001',
        shopper_email: 'shopper@example.com',
        holder_name: 'Rabbit User',
        browser_info: {
          os_type: 'ANDROID',
          terminal_type: 'APP',
        },
      },
    },
  },
  th_rabbit_linepay_usd: {
    product_no: 'DEP-SINGLEPAYMENT-RABBITLINEPAY-USD',
    amount: { amount: '100.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      country_code: 'TH',
      product_detail: 'Single Payment Rabbit LINE Pay order for %s',
      singlepayment_rabbitlinepay: {
        origin: 'merchant.example.com',
        shopper_reference: 'CUSTOMER_001',
        shopper_email: 'shopper@example.com',
        holder_name: 'Rabbit User',
        browser_info: {
          os_type: 'ANDROID',
          terminal_type: 'APP',
        },
      },
    },
  },
  th_rabbit_linepay_usd2: {
    product_no: 'DEP-FUTUREPAY_COLLECT-RABBITLINEPAY-USD',
    amount: { amount: '100.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      country_code: 'TH',
      product_detail: 'Single Payment Rabbit LINE Pay order for %s',
      singlepayment_rabbitlinepay: {
        origin: 'merchant.example.com',
        shopper_reference: 'CUSTOMER_001',
        shopper_email: 'shopper@example.com',
        holder_name: 'Rabbit User',
        browser_info: {
          os_type: 'ANDROID',
          terminal_type: 'APP',
        },
      },
    },
  },
  th_kplus_usd: {
    product_no: 'DEP-SINGLEPAYMENT-KPLUS-USD',
    amount: { amount: '45.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      country_code: 'TH',
      product_detail: 'KPlus order for %s',
      singlepayment_kplus: {
        origin: 'https://merchant.example.com',
        shopper_reference: 'KPLUS-CUSTOMER-001',
        shopper_email: 'shopper@example.com',
        holder_name: 'Test User',
        browser_info: {
          os_type: 'ANDROID',
          terminal_type: 'WEB',
        },
      },
    },
  },
  th_tmn_usd: {
    product_no: 'DEP-SINGLEPAYMENT-TMN-USD',
    amount: { amount: '100.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      country_code: 'TH',
      product_detail: 'Test TrueMoney Wallet USD order for %s',
      singlepayment_tmn: {
        shopper_email: 'payer.usd@example.com',
        holder_name: 'Test USD Payer',
        origin: 'https://merchant.example.com',
        shopper_reference: 'TEST-TMN-PAYER-USD-000001',
        browser_info: {
          os_type: 'ANDROID',
          terminal_type: 'WEB',
        },
      },
    },
  },
  my_tng: {
    product_no: 'DEP-SINGLEPAYMENT-TNG-MYR',
    amount: { amount: '45.00', currency_code: 'MYR' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      country_code: 'MY',
      product_detail: 'Single Payment TNG order for %s',
      singlepayment_tng: {
        origin: 'merchant.example.com',
        shopper_reference: 'CUSTOMER_001',
        shopper_email: 'shopper@example.com',
        holder_name: 'Test User',
        browser_info: {
          os_type: 'IOS',
          terminal_type: 'APP',
        },
      },
    },
  },
  my_tng_usd: {
    product_no: 'DEP-SINGLEPAYMENT-TNG-USD',
    amount: { amount: '45.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      country_code: 'MY',
      product_detail: 'Single Payment TNG order for %s',
      singlepayment_tng: {
        origin: 'merchant.example.com',
        shopper_reference: 'CUSTOMER_001',
        shopper_email: 'shopper@example.com',
        holder_name: 'Test User',
        browser_info: {
          os_type: 'IOS',
          terminal_type: 'APP',
        },
      },
    },
  },
  my_boost_usd: {
    product_no: 'DEP-SINGLEPAYMENT-BOOST-USD',
    amount: { amount: '45.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      country_code: 'MY',
      product_detail: 'Boost USD test order for %s',
      singlepayment_boost: {
        origin: 'merchant.example.com',
        shopper_reference: 'BOOST_TEST_SHOPPER_001',
        shopper_email: 'shopper@example.com',
        holder_name: 'Test Shopper',
        browser_info: {
          os_type: 'ANDROID',
          terminal_type: 'WEB',
        },
      },
    },
  },
  my_tng_usd2: {
    product_no: 'DEP-FUTUREPAY_COLLECT-TNG-USD',
    amount: { amount: '45.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      country_code: 'MY',
      product_detail: 'Single Payment TNG order for %s',
      singlepayment_tng: {
        origin: 'merchant.example.com',
        shopper_reference: 'CUSTOMER_001',
        shopper_email: 'shopper@example.com',
        holder_name: 'Test User',
        browser_info: {
          os_type: 'IOS',
          terminal_type: 'APP',
        },
      },
    },
  },
  my_fpx_usd: {
    product_no: 'DEP-FUTUREPAY_COLLECT-FPX-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {
        shopper_email: 'customer@example.com',
        telephone_number: '60123456789',
        product_name: 'Bank Transfer Checkout',
      },
    },
  },
  mx_spei_usd: {
    product_no: 'DEP-FUTUREPAY_COLLECT-SPEI-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {
        shopper_email: 'spei-test@example.com',
        country_code: 'MX',
      },
    },
  },
  international_credit_cards: {
    product_no: 'DEP-FUTUREPAY_COLLECT-COLLECT-USD',
    amount: { amount: '99.99', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {
        country_code: 'US',
        product_detail: 'Collect order for %s',
        product_name: 'Collect Checkout',
        shopper_reference: 'CUSTOMER_001',
        origin: 'merchant.example.com',
      },
    },
  },
  'keypay-intercard-usd': {
    product_no: 'DEP-GENERAL-INTERCARD-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {
        product_name: 'Intercard test order',
        product_detail: 'Test order %s',
      },
    },
  },
  'keypay-intercard-hkd': {
    product_no: 'DEP-GENERAL-INTERCARD-HKD',
    amount: { amount: '10.00', currency_code: 'HKD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {
        product_name: 'Intercard test order',
        product_detail: 'Test order %s',
      },
    },
  },
  googlepay_usd: {
    product_no: 'DEP-LOKI-GOOGLEPAY-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
  },
  pix_brl: {
    product_no: 'DEP-FUTUREPAY_COLLECT-PIX-USD',
    amount: { amount: '12.34', currency_code: 'BRL' },
    return_url: env.callbackUrlDeposit,
    issue_invoice: false,
    checkout_url_type: 'direct',
    payment_order: {
      collect: {
        country_code: 'BR',
        product_detail: 'Pix order %s',
        product_name: 'Pix Checkout',
        shopper_reference: 'SHOPPER-PIX-BRL-000001',
        shopper_email: 'customer@example.com',
        origin: 'https://merchant.example.com/checkout',
      },
    },
  },
  id_dana_usd: {
    product_no: 'DEP-SINGLEPAYMENT-DANA-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      country_code: 'ID',
      product_detail: 'Dana USD test order %s',
      singlepayment_dana: {
        origin: 'merchant.example.com',
        shopper_reference: 'DANA-TEST-USD-001',
        shopper_email: 'dana.test@example.com',
        holder_name: 'Dana Test User',
        browser_info: {
          os_type: 'ANDROID',
          terminal_type: 'WEB',
        },
      },
    },
  },
  duitnowqr_usd: {
    product_no: 'DEP-FUTUREPAY_COLLECT-DUITNOWQR-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {
        shopper_email: 'customer@example.com',
        telephone_number: '60321414552',
        product_name: 'QR Checkout',
      },
    },
  },
  cashapp_usd: {
    product_no: 'DEP-FUTUREPAY_COLLECT-CASHAPP-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {},
    },
  },
  gcash_usd: {
    product_no: 'DEP-FUTUREPAY_COLLECT-GCASHPH-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
  },
  'JCB-USD': { product_no: 'DEP-FUTUREPAY_COLLECT-GENERALJCBCOLLECT-USD', amount: { amount: '99.99', currency_code: 'USD' }, return_url: env.callbackUrlDeposit },
  'JCB-JPY': { product_no: 'DEP-FUTUREPAY_COLLECT-GENERALJCBCOLLECT-JPY', amount: { amount: '1000', currency_code: 'JPY' }, return_url: env.callbackUrlDeposit },
  'PAYPAY-JPY': { product_no: 'DEP-FUTUREPAY_COLLECT-PAYPAY-JPY', amount: { amount: '1000', currency_code: 'JPY' }, return_url: env.callbackUrlDeposit, payment_order: { collect: {} } },
  'ALIPAY-CNY': { product_no: 'DEP-FUTUREPAY_COLLECT-ALIPAYCN-CNY', amount: { amount: '188.00', currency_code: 'CNY' }, return_url: env.callbackUrlDeposit },
  'ALIPAY-HKD': { product_no: 'DEP-FUTUREPAY_COLLECT-ALIPAYHK-HKD', amount: { amount: '188.00', currency_code: 'HKD' }, return_url: env.callbackUrlDeposit },
  'ALIPAYCN-USD': { product_no: 'DEP-FUTUREPAY_COLLECT-ALIPAYCN-USD', amount: { amount: '10.00', currency_code: 'USD' }, return_url: env.callbackUrlDeposit },
  'ALIPAYHK-USD': { product_no: 'DEP-FUTUREPAY_COLLECT-ALIPAYHK-USD', amount: { amount: '10.00', currency_code: 'USD' }, return_url: env.callbackUrlDeposit },
  'ALIPAY-8000': { product_no: 'DEP-HONGYUNPAY-ALIPAY8000-CNY', amount: { amount: '100.00', currency_code: 'CNY' }, return_url: env.callbackUrlDeposit },
  'ALIPAY-6014': { product_no: 'DEP-HONGYUNPAY-ALIPAY6014-CNY', amount: { amount: '120.00', currency_code: 'CNY' }, return_url: env.callbackUrlDeposit },
  'ALIPAY-6014-USD': { product_no: 'DEP-HONGYUNPAY-ALIPAY6014-USD', amount: { amount: '120.00', currency_code: 'USD' }, return_url: env.callbackUrlDeposit },
  'WECHAT-6013': { product_no: 'DEP-HONGYUNPAY-WECHAT6013-CNY', amount: { amount: '10.00', currency_code: 'CNY' }, return_url: env.callbackUrlDeposit },
  'WECHAT-6038': { product_no: 'DEP-HONGYUNPAY-WECHAT6038-CNY', amount: { amount: '10.00', currency_code: 'CNY' }, return_url: env.callbackUrlDeposit },
  'WECHAT-6016': { product_no: 'DEP-HONGYUNPAY-WECHAT6016-CNY', amount: { amount: '150.00', currency_code: 'CNY' }, return_url: env.callbackUrlDeposit },
  'WECHAT-6016-USD': { product_no: 'DEP-HONGYUNPAY-WECHAT6016-USD', amount: { amount: '100.00', currency_code: 'USD' }, return_url: env.callbackUrlDeposit },
  'cmoney-intercard': { product_no: 'DEP-CMONEY-INTERCARD-USD', amount: { amount: '100.00', currency_code: 'USD' }, return_url: env.callbackUrlDeposit },
  'loki-intercard-usd': {
    product_no: 'DEP-LOKI-INTERCARDMY-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {
        shopper_email: 'test@example.com',
      },
    },
  },
  'loki-googlepay-my-usd': {
    product_no: 'DEP-LOKI-GOOGLEPAYMY-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
  },
  'loki-googlepay-sg-usd': {
    product_no: 'DEP-LOKI-GOOGLEPAYSG-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
  },
  'loki-googlepay-vn-usd': {
    product_no: 'DEP-LOKI-GOOGLEPAYVN-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
  },
  'loki-googlepay-th-usd': {
    product_no: 'DEP-LOKI-GOOGLEPAYTH-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
  },
  'loki-googlepay-ph-usd': {
    product_no: 'DEP-LOKI-GOOGLEPAYPH-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
  },
  'loki-googlepay-id-usd': {
    product_no: 'DEP-LOKI-GOOGLEPAYID-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
  },
  'loki-googlepay-hk-usd': {
    product_no: 'DEP-LOKI-GOOGLEPAYHK-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
  },
  'loki-googlepay-jp-jpy': {
    product_no: 'DEP-LOKI-GOOGLEPAYJP-JPY',
    amount: { amount: '100', currency_code: 'JPY' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {
        product_name: 'Google Pay Japan Test',
        product_detail: 'Test order for %s',
        shopper_reference: 'shopper-test-001',
        shopper_email: 'shopper@example.com',
        telephone_number: '+819012345678',
        origin: 'https://merchant.example.com',
      },
    },
  },
  'loki-applepay-usd': {
    product_no: 'DEP-LOKI-APPLEPAY-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    checkout_url_type: 'direct',
    payment_order: {
      collect: {
        product_name: 'Apple Pay USD Test',
        product_detail: 'Test order for %s',
        shopper_reference: 'shopper-test-001',
        shopper_email: 'shopper@example.com',
        telephone_number: '+14155550100',
        origin: 'https://merchant.example.com',
      },
    },
  },
  'loki-applepay-my-usd': {
    product_no: 'DEP-LOKI-APPLEPAYMY-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    checkout_url_type: 'direct',
    payment_order: {
      collect: {
        product_name: 'Apple Pay Malaysia Test',
        product_detail: 'Test order for %s',
        shopper_reference: 'shopper-test-001',
        shopper_email: 'shopper@example.com',
        telephone_number: '+60123456789',
        origin: 'https://merchant.example.com',
      },
    },
  },
  'loki-applepay-ph-usd': {
    product_no: 'DEP-LOKI-APPLEPAYPH-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    checkout_url_type: 'direct',
    payment_order: {
      collect: {
        product_name: 'Apple Pay Philippines Test',
        product_detail: 'Test order for %s',
        shopper_reference: 'shopper-test-001',
        shopper_email: 'shopper@example.com',
        telephone_number: '+639123456789',
        origin: 'https://merchant.example.com',
      },
    },
  },
  'loki-applepay-sg-usd': {
    product_no: 'DEP-LOKI-APPLEPAYSG-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    checkout_url_type: 'direct',
    payment_order: {
      collect: {
        product_name: 'Apple Pay Singapore Test',
        product_detail: 'Test order for %s',
        shopper_reference: 'shopper-test-001',
        shopper_email: 'shopper@example.com',
        telephone_number: '+6591234567',
        origin: 'https://merchant.example.com',
      },
    },
  },
  'loki-applepay-th-usd': {
    product_no: 'DEP-LOKI-APPLEPAYTH-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    checkout_url_type: 'direct',
    payment_order: {
      collect: {
        product_name: 'Apple Pay Thailand Test',
        product_detail: 'Test order for %s',
        shopper_reference: 'shopper-test-001',
        shopper_email: 'shopper@example.com',
        telephone_number: '+66812345678',
        origin: 'https://merchant.example.com',
      },
    },
  },
  'loki-applepay-vn-usd': {
    product_no: 'DEP-LOKI-APPLEPAYVN-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    checkout_url_type: 'direct',
    payment_order: {
      collect: {
        product_name: 'Apple Pay Vietnam Test',
        product_detail: 'Test order for %s',
        shopper_reference: 'shopper-test-001',
        shopper_email: 'shopper@example.com',
        telephone_number: '+84912345678',
        origin: 'https://merchant.example.com',
      },
    },
  },
  'loki-applepay-hk-usd': {
    product_no: 'DEP-LOKI-APPLEPAYHK-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    checkout_url_type: 'direct',
    payment_order: {
      collect: {
        product_name: 'Apple Pay Hong Kong Test',
        product_detail: 'Test order for %s',
        shopper_reference: 'shopper-test-001',
        shopper_email: 'shopper@example.com',
        telephone_number: '+85291234567',
        origin: 'https://merchant.example.com',
      },
    },
  },
  'loki-applepay-id-usd': {
    product_no: 'DEP-LOKI-APPLEPAYID-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    checkout_url_type: 'direct',
    payment_order: {
      collect: {
        product_name: 'Apple Pay Indonesia Test',
        product_detail: 'Test order for %s',
        shopper_reference: 'shopper-test-001',
        shopper_email: 'shopper@example.com',
        telephone_number: '+6281234567890',
        origin: 'https://merchant.example.com',
      },
    },
  },
  'loki-applepay-jp-jpy': {
    product_no: 'DEP-LOKI-APPLEPAYJP-JPY',
    amount: { amount: '100', currency_code: 'JPY' },
    return_url: env.callbackUrlDeposit,
    checkout_url_type: 'direct',
    payment_order: {
      collect: {
        product_name: 'Apple Pay Japan Test',
        product_detail: 'Test order for %s',
        shopper_reference: 'shopper-test-001',
        shopper_email: 'shopper@example.com',
        telephone_number: '+819012345678',
        origin: 'https://merchant.example.com',
      },
    },
  },
  'loki-intercard-sg-usd': {
    product_no: 'DEP-LOKI-INTERCARDSG-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {
        shopper_email: 'test@example.com',
      },
    },
  },
  'loki-intercard-sg-sgd': {
    product_no: 'DEP-LOKI-INTERCARD-SGD',
    amount: { amount: '10.00', currency_code: 'SGD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {
        product_name: 'Test Order',
        product_detail: 'Test order',
        shopper_email: 'test@example.com',
        origin: 'https://merchant.example.com',
      },
    },
  },
  'loki-intercard-vn-usd': {
    product_no: 'DEP-LOKI-INTERCARDVN-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {
        shopper_email: 'test@example.com',
      },
    },
  },
  'loki-intercard-th-usd': {
    product_no: 'DEP-LOKI-INTERCARDTH-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {
        shopper_email: 'test@example.com',
      },
    },
  },
  'loki-intercard-ph-usd': {
    product_no: 'DEP-LOKI-INTERCARDPH-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {
        shopper_email: 'test@example.com',
      },
    },
  },
  'loki-intercard-id-usd': {
    product_no: 'DEP-LOKI-INTERCARDID-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {
        shopper_email: 'test@example.com',
      },
    },
  },
  'loki-intercard-hk-usd': {
    product_no: 'DEP-LOKI-INTERCARDHK-USD',
    amount: { amount: '10.00', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {
        shopper_email: 'test@example.com',
      },
    },
  },
  'ez-intercard-usd': {
    product_no: 'DEP-EZPAY-INTERCARD-USD',
    amount: { amount: '99.99', currency_code: 'USD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {
        country_code: 'US',
        product_detail: 'USD intercard order for %s',
        product_name: 'USD Checkout',
        shopper_reference: 'CUSTOMER_001',
        origin: 'https://www.fellowproducts.com.tw/products/ekgpro',
      },
    },
  },
  'ez-intercard-hkd': {
    product_no: 'DEP-EZPAY-INTERCARD-HKD',
    amount: { amount: '121.00', currency_code: 'HKD' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {
        country_code: 'HK',
        product_detail: 'HKD intercard order for %s',
        product_name: 'HKD Checkout',
        shopper_reference: 'CUSTOMER_002',
        origin: 'https://www.fellowproducts.com.tw/products/fellow-espresso-series1',
      },
    },
  },
  'ez-intercard-jpy': {
    product_no: 'DEP-EZPAY-INTERCARD-JPY',
    amount: { amount: '1000', currency_code: 'JPY' },
    return_url: env.callbackUrlDeposit,
    payment_order: {
      collect: {
        country_code: 'JP',
        product_detail: 'JPY intercard order for %s',
        product_name: 'JPY Checkout',
        shopper_reference: 'CUSTOMER_003',
        origin: 'https://www.fellowproducts.com.tw/products/carter-move-mug-1',
      },
    },
  },
});

/**
 * Builds a legacy deposit payload with a domain-generated merchant reference.
 *
 * @param env Runtime environment containing endpoint and signing configuration.
 * @param channel Deposit channel selected by the caller.
 * @param makeId ID factory used to create the final merchant reference.
 * @param overrides Optional legacy request overrides; merchant reference is ignored.
 * @returns A signed deposit payload.
 * @throws {TypeError} When the generated payload cannot be signed.
 */
export const createDepositPayload = (
  env: CliEnv,
  channel: DepositChannel,
  makeId: (prefix: string) => string,
  overrides: DepositRequestOverrides = {},
): DepositPayload => {
  const template = createDepositTemplates(env)[channel];
  const payload: DepositPayload = {
    product_no: overrides.productNo || template.product_no,
    merchant_ref: makeId('TEST_ORDER_'),
    amount: {
      amount: overrides.amount || template.amount.amount,
      currency_code: overrides.currencyCode || template.amount.currency_code,
    },
  };
  const signFields = ['amount.amount', 'amount.currency_code', 'merchant_ref', 'product_no'];

  if (overrides.returnUrl ?? template.return_url) {
    payload.return_url = overrides.returnUrl ?? template.return_url;
  }

  if (overrides.collect) {
    payload.payment_order = {
      collect: overrides.collect,
    };
  } else if (template.payment_order) {
    payload.payment_order = template.payment_order;
  }

  if (template.issue_invoice !== undefined && !overrides.collect) {
    payload.issue_invoice = template.issue_invoice;
  }

  if (template.invoice && !overrides.collect) {
    payload.invoice = template.invoice;
  }

  if (template.checkout_url_type && !overrides.collect) {
    payload.checkout_url_type = template.checkout_url_type;
  }

  return {
    ...payload,
    sign: generateSign(payload, signFields, overrides.signKey || env.signKey),
  };
};

/**
 * Builds a deposit command request and resolves the correct merchant token from the selected channel.
 *
 * @param env Runtime environment containing endpoints, signing config, and merchant tokens.
 * @param channel Deposit channel selected by the caller.
 * @param makeId ID factory used to create unique merchant references.
 * @param overrides Optional request overrides for manual CLI-driven testing.
 * @returns A runner-compatible deposit request with channel-scoped authorization.
 * @throws {TypeError} When the configured base URL or deposit URL cannot be composed into a valid request URL.
 */
export const createDepositRequest = (
  env: CliEnv,
  channel: DepositChannel,
  makeId: (prefix: string) => string,
  overrides: DepositRequestOverrides = {},
): CommandRequest => ({
  name: `deposit:create:${channel}`,
  method: 'POST',
  url: joinUrl(overrides.baseUrl || env.baseUrl, overrides.depositUrl || env.depositUrl),
  headers: {
    Authorization:
      `ApiKey ${overrides.apiKey || getMerchantToken(env, resolveDepositMerchantTokenKey(channel))}`,
    'Content-Type': 'application/json',
  },
  payload: createDepositPayload(env, channel, makeId, overrides),
});

const cloneUnknown = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

/**
 * Builds a structured deposit payload with the final merchant reference assigned after channel values.
 *
 * @param env Runtime environment containing endpoint and signing configuration.
 * @param channel Deposit channel selected by the caller.
 * @param makeId ID factory used to create the final merchant reference.
 * @param overrides Structured form values and optional transport overrides.
 * @returns A signed structured deposit payload.
 * @throws {TypeError} When the selected channel template cannot be composed.
 */
export const createStructuredDepositPayload = (
  env: CliEnv,
  channel: DepositChannel,
  makeId: (prefix: string) => string,
  overrides: StructuredDepositRequestOverrides,
): DepositPayload => {
  const channelValues = cloneUnknown(overrides.channelValues || {});
  const merchantRef = makeId('TEST_ORDER_');
  const payload = {
    product_no: overrides.commonValues.productNo,
    amount: {
      amount: overrides.commonValues.amount,
      currency_code: overrides.commonValues.currencyCode,
    },
    ...(channelValues as Record<string, unknown>),
    merchant_ref: merchantRef,
  } as DepositPayload;
  const signFields = ['amount.amount', 'amount.currency_code', 'merchant_ref', 'product_no'];

  if (overrides.commonValues.returnUrl) {
    payload.return_url = overrides.commonValues.returnUrl;
  }

  return {
    ...payload,
    sign: generateSign(payload, signFields, overrides.signKey || env.signKey),
  };
};

/**
 * Builds a structured deposit command request from form values and resolves channel-scoped authorization.
 *
 * @param env Runtime environment containing endpoints, signing config, and merchant tokens.
 * @param channel Deposit channel selected by the caller.
 * @param makeId ID factory used to create unique merchant references.
 * @param overrides Structured form-derived values and optional transport overrides.
 * @returns A runner-compatible deposit request with channel-scoped authorization.
 * @throws {TypeError} When the configured base URL or deposit URL cannot be composed into a valid request URL.
 */
export const createStructuredDepositRequest = (
  env: CliEnv,
  channel: DepositChannel,
  makeId: (prefix: string) => string,
  overrides: StructuredDepositRequestOverrides,
): CommandRequest => ({
  name: `deposit:create:${channel}`,
  method: 'POST',
  url: joinUrl(overrides.baseUrl || env.baseUrl, overrides.depositUrl || env.depositUrl),
  headers: {
    Authorization:
      `ApiKey ${overrides.apiKey || getMerchantToken(env, resolveDepositMerchantTokenKey(channel))}`,
    'Content-Type': 'application/json',
  },
  payload: createStructuredDepositPayload(env, channel, makeId, overrides),
});
