import { join } from 'path';
import {
  DEPOSIT_CHANNEL_MANIFEST,
  DEPOSIT_CHANNELS,
  resolveDepositApiKey,
  type CliEnv,
  type DepositChannel,
} from '../core/env';
import {
  stripTransientMerchantReferenceKeys,
  type PersistentPresetProjection,
  writePresetJsonObject,
} from '../core/presetStorage';
import {
  isNonBlankPresetString,
  isPresetFieldMap,
  isPresetJsonObject,
  readValidatedPresetJsonObject,
} from '../core/presetValidation';
import type {
  DepositChannelValues,
  DepositCommonValues,
  DepositFormValues,
} from '../domains/deposit';
import type {
  DepositDefaultsResponse,
  DepositFieldMap,
} from './web';

const textField = (label: string, required = false) => ({
  kind: 'text' as const,
  label,
  required,
});

const numberField = (label: string, required = false) => ({
  kind: 'number' as const,
  label,
  required,
});

const textareaField = (label: string, required = false) => ({
  kind: 'textarea' as const,
  label,
  required,
});

const selectField = (
  label: string,
  options: Array<{ label: string; value: string }>,
  required = false,
) => ({
  kind: 'select' as const,
  label,
  options,
  required,
});

const booleanField = (label: string, required = false) => ({
  kind: 'boolean' as const,
  label,
  required,
});

const objectField = (label: string, fields: DepositFieldMap) => ({
  kind: 'object' as const,
  label,
  fields,
});

const arrayField = (label: string, itemLabel: string, itemSchema: DepositFieldMap) => ({
  kind: 'array' as const,
  label,
  itemLabel,
  itemSchema: objectField(itemLabel, itemSchema),
});

export type DepositCommonConfig = {
  schema: DepositFieldMap;
  values: Partial<DepositCommonValues>;
};

export type DepositChannelConfig = {
  commonValues: Partial<DepositCommonValues>;
  schema: DepositFieldMap;
  values: DepositChannelValues;
};

export type DepositPresetStore = {
  common: DepositCommonConfig;
  channels: Record<DepositChannel, DepositChannelConfig>;
};

export type DepositPresetSource = {
  common?: Partial<DepositCommonConfig>;
  channels?: Partial<Record<DepositChannel, Partial<DepositChannelConfig>>>;
};

const COMMON_SCHEMA: DepositFieldMap = {
  productNo: textField('Product number', true),
  merchantRef: textField('Merchant reference'),
  amount: textField('Amount', true),
  currencyCode: textField('Currency code', true),
  returnUrl: textField('Return URL', true),
};

const REQUIRED_DEPOSIT_COMMON_SCHEMA_KEYS = ['productNo', 'amount', 'currencyCode', 'returnUrl'] as const;
const REQUIRED_DEPOSIT_CHANNEL_COMMON_KEYS = ['productNo', 'amount', 'currencyCode'] as const;

const validateDepositCommonProjection = (source: Record<string, unknown>): string | undefined => {
  const schema = source.schema;
  if (!isPresetFieldMap(schema)) {
    return 'Deposit common preset schema must be a valid field map.';
  }

  if (!REQUIRED_DEPOSIT_COMMON_SCHEMA_KEYS.every((key) => key in schema)) {
    return 'Deposit common preset schema is missing required fields.';
  }

  if (!isPresetJsonObject(source.values)) {
    return 'Deposit common preset values must be an object.';
  }

  if (!isNonBlankPresetString(source.values.returnUrl)) {
    return 'Deposit common preset values.returnUrl must be a non-blank string.';
  }

  return undefined;
};

const validateDepositChannelProjection = (source: Record<string, unknown>): string | undefined => {
  if (!isPresetJsonObject(source.commonValues)) {
    return 'Deposit channel commonValues must be an object.';
  }

  for (const key of REQUIRED_DEPOSIT_CHANNEL_COMMON_KEYS) {
    if (!isNonBlankPresetString(source.commonValues[key])) {
      return `Deposit channel commonValues.${key} must be a non-blank string.`;
    }
  }

  if (
    'returnUrl' in source.commonValues &&
    !isNonBlankPresetString(source.commonValues.returnUrl)
  ) {
    return 'Deposit channel commonValues.returnUrl must be a non-blank string when provided.';
  }

  const schema = source.schema;
  if (!isPresetFieldMap(schema)) {
    return 'Deposit channel schema must be a valid field map.';
  }

  if (!isPresetJsonObject(source.values)) {
    return 'Deposit channel values must be an object.';
  }

  return undefined;
};

const SOUTH_AFRICA_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    collect: objectField('Collect payload', {
      country_code: textField('Country code', true),
      product_detail: textareaField('Product detail', true),
      product_name: textField('Product name', true),
      shopper_reference: textField('Shopper reference', true),
      origin: textField('Origin', true),
    }),
  }),
};

const JCB_SCHEMA = SOUTH_AFRICA_SCHEMA;

const EZ_INTERCARD_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    collect: objectField('Collect payload', {
      country_code: textField('Country code'),
      product_detail: textareaField('Product detail', true),
      product_name: textField('Product name', true),
      shopper_reference: textField('Shopper reference'),
      origin: textField('Origin'),
    }),
  }),
};

const KEYPAY_INTERCARD_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    collect: objectField('Collect payload', {
      product_name: textField('Product name', true),
      product_detail: textareaField('Product detail', true),
    }),
  }),
};

const SIMPLE_COLLECT_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    collect: objectField('Collect payload', {
      country_code: textField('Country code', true),
      product_detail: textareaField('Product detail', true),
      product_name: textField('Product name', true),
    }),
  }),
};

const LINEPAY_PACKAGE_SCHEMA: DepositFieldMap = {
  id: textField('Package ID', true),
  name: textField('Package name', true),
  amount: textField('Package amount', true),
  products: arrayField('Products', 'Product', {
    id: textField('Product ID', true),
    name: textField('Product name', true),
    quantity: numberField('Quantity', true),
    price: textField('Price', true),
  }),
};

const LINEPAY_SCHEMA: DepositFieldMap = {
  checkout_url_type: selectField(
    'Checkout URL type',
    [
      { label: 'Direct', value: 'direct' },
      { label: 'LionPage', value: 'lionpage' },
    ],
    false,
  ),
  payment_order: objectField('Payment order', {
    linepay_online: objectField('LINE Pay online', {
      confirm_url: textField('Confirm URL', true),
      cancel_url: textField('Cancel URL', true),
      packages: arrayField('Packages', 'Package', LINEPAY_PACKAGE_SCHEMA),
    }),
  }),
};

const LINEPAY_INVOICE_SCHEMA: DepositFieldMap = {
  ...LINEPAY_SCHEMA,
  issue_invoice: booleanField('Issue invoice', true),
  invoice: objectField('Invoice', {
    relate_number: textField('Relate number', true),
    print: textField('Print', true),
    donation: textField('Donation', true),
    tax_type: textField('Tax type', true),
    sales_amount: textField('Sales amount', true),
    inv_type: textField('Invoice type', true),
    vat: textField('VAT', true),
    customer_email: textField('Customer email', true),
    items: arrayField('Invoice items', 'Invoice item', {
      item_seq: textField('Item sequence', true),
      item_name: textField('Item name', true),
      item_count: textField('Item count', true),
      item_word: textField('Item unit', true),
      item_price: textField('Item price', true),
      item_amount: textField('Item amount', true),
    }),
  }),
};

const UPI_SCHEMA: DepositFieldMap = {
  checkout_url_type: selectField(
    'Checkout URL type',
    [
      { label: 'Direct', value: 'direct' },
      { label: 'LionPage', value: 'lionpage' },
    ],
    false,
  ),
};

const PIX_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    collect: objectField('Collect payload', {
      country_code: textField('Country code', true),
      product_detail: textareaField('Product detail', true),
      product_name: textField('Product name', true),
      shopper_reference: textField('Shopper reference', true),
      shopper_email: textField('Shopper email', true),
      origin: textField('Origin', true),
    }),
  }),
};

const GOOGLEPAY_JP_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    collect: objectField('Collect payload', {
      product_name: textField('Product name', true),
      product_detail: textareaField('Product detail', true),
      shopper_reference: textField('Shopper reference', true),
      shopper_email: textField('Shopper email', true),
      telephone_number: textField('Telephone number', true),
      origin: textField('Origin', true),
    }),
  }),
};

const APPLEPAY_SCHEMA: DepositFieldMap = {
  ...UPI_SCHEMA,
  ...GOOGLEPAY_JP_SCHEMA,
};

const WORLDPAY_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    worldpay: objectField('Worldpay', {
      payer_key: textField('Payer key', true),
      payer_name: textField('Payer name', true),
    }),
  }),
};

const CO_BASE_FIELDS: DepositFieldMap = {
  country_code: textField('Country code', true),
  product_detail: textareaField('Product detail', true),
};

const CO_BANK_TRANSFER_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    ...CO_BASE_FIELDS,
    singlepayment_banktransferco: objectField('Bank transfer', {
      shopper_email: textField('Shopper email', true),
      bank_name: textField('Bank name', true),
      tax_type: textField('Tax type', true),
      personal_tax_id: textField('Personal tax ID', true),
      origin: textField('Origin', true),
      shopper_reference: textField('Shopper reference', true),
    }),
  }),
};

const CO_CASH_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    ...CO_BASE_FIELDS,
    singlepayment_cashco: objectField('Cash payment', {
      shopper_email: textField('Shopper email', true),
      bank_name: textField('Bank name', true),
      origin: textField('Origin', true),
      shopper_reference: textField('Shopper reference', true),
    }),
  }),
};

const CO_NEQUI_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    ...CO_BASE_FIELDS,
    singlepayment_nequico: objectField('Nequi', {
      shopper_email: textField('Shopper email', true),
      holder_name: textField('Holder name', true),
      telephone_number: textField('Telephone number', true),
      tax_type: textField('Tax type', true),
      personal_tax_id: textField('Personal tax ID', true),
      origin: textField('Origin', true),
      shopper_reference: textField('Shopper reference', true),
    }),
  }),
};

const CO_PSE_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    ...CO_BASE_FIELDS,
    singlepayment_pseco: objectField('PSE', {
      shopper_email: textField('Shopper email', true),
      holder_name: textField('Holder name', true),
      telephone_number: textField('Telephone number', true),
      bank_name: textField('Bank name', true),
      tax_type: textField('Tax type', true),
      personal_tax_id: textField('Personal tax ID', true),
      origin: textField('Origin', true),
      shopper_reference: textField('Shopper reference', true),
    }),
  }),
};

const TH_RABBIT_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    country_code: textField('Country code', true),
    product_detail: textareaField('Product detail', true),
    singlepayment_rabbitlinepay: objectField('Rabbit LINE Pay', {
      origin: textField('Origin', true),
      shopper_reference: textField('Shopper reference', true),
      shopper_email: textField('Shopper email', true),
      holder_name: textField('Holder name', true),
      browser_info: objectField('Browser info', {
        os_type: textField('OS type', true),
        terminal_type: textField('Terminal type', true),
      }),
    }),
  }),
};

const TNG_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    country_code: textField('Country code', true),
    product_detail: textareaField('Product detail', true),
    singlepayment_tng: objectField('Touch n Go', {
      origin: textField('Origin', true),
      shopper_reference: textField('Shopper reference', true),
      shopper_email: textField('Shopper email', true),
      holder_name: textField('Holder name', true),
      browser_info: objectField('Browser info', {
        os_type: textField('OS type', true),
        terminal_type: textField('Terminal type', true),
      }),
    }),
  }),
};

const KPLUS_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    country_code: textField('Country code', true),
    product_detail: textareaField('Product detail', true),
    singlepayment_kplus: objectField('KPlus', {
      origin: textField('Origin', true),
      shopper_reference: textField('Shopper reference', true),
      shopper_email: textField('Shopper email', true),
      holder_name: textField('Holder name', true),
      browser_info: objectField('Browser info', {
        os_type: textField('OS type', true),
        terminal_type: textField('Terminal type', true),
      }),
    }),
  }),
};

const TMN_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    country_code: textField('Country code', true),
    product_detail: textareaField('Product detail', true),
    singlepayment_tmn: objectField('TrueMoney', {
      shopper_email: textField('Shopper email', true),
      holder_name: textField('Holder name', true),
      origin: textField('Origin', true),
      shopper_reference: textField('Shopper reference', true),
      browser_info: objectField('Browser info', {
        os_type: textField('OS type', true),
        terminal_type: textField('Terminal type', true),
      }),
    }),
  }),
};

const BOOST_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    country_code: textField('Country code', true),
    product_detail: textareaField('Product detail', true),
    singlepayment_boost: objectField('Boost', {
      origin: textField('Origin', true),
      shopper_reference: textField('Shopper reference', true),
      shopper_email: textField('Shopper email', true),
      holder_name: textField('Holder name', true),
      browser_info: objectField('Browser info', {
        os_type: textField('OS type', true),
        terminal_type: textField('Terminal type', true),
      }),
    }),
  }),
};

const DANA_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    country_code: textField('Country code', true),
    product_detail: textareaField('Product detail', true),
    singlepayment_dana: objectField('DANA', {
      origin: textField('Origin', true),
      shopper_reference: textField('Shopper reference', true),
      shopper_email: textField('Shopper email', true),
      holder_name: textField('Holder name', true),
      browser_info: objectField('Browser info', {
        os_type: textField('OS type', true),
        terminal_type: textField('Terminal type', true),
      }),
    }),
  }),
};

const DUITNOW_QR_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    collect: objectField('Collect payload', {
      shopper_email: textField('Shopper email', true),
      telephone_number: textField('Telephone number', true),
      product_name: textField('Product name', true),
    }),
  }),
};

const FPX_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    collect: objectField('Collect payload', {
      product_name: textField('Product name', true),
      shopper_email: textField('Shopper email', true),
      telephone_number: textField('Telephone number', true),
    }),
  }),
};

const SPEI_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    collect: objectField('Collect payload', {
      shopper_email: textField('Shopper email', true),
      country_code: textField('Country code'),
    }),
  }),
};

const SHOPPER_EMAIL_FIELD = textField('Shopper email', true);

const createEmailCollectSchema = (additionalFields: DepositFieldMap = {}): DepositFieldMap => ({
  payment_order: objectField('Payment order', {
    collect: objectField('Collect payload', {
      ...additionalFields,
      shopper_email: SHOPPER_EMAIL_FIELD,
    }),
  }),
});

const EMAIL_COLLECT_SCHEMA = createEmailCollectSchema();

const LOKI_INTERCARD_SGD_SCHEMA = createEmailCollectSchema({
  product_name: textField('Product name', true),
  product_detail: textareaField('Product detail', true),
  origin: textField('Origin', true),
});

const EMPTY_COLLECT_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    collect: objectField('Collect payload', {}),
  }),
};

const SKRILL_SCHEMA: DepositFieldMap = {
  payment_order: objectField('Payment order', {
    collect: objectField('Collect payload', {
      shopper_email: textField('Shopper email', true),
      holder_name: textField('Holder name', true),
    }),
  }),
};

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

const getSeedCommonConfig = (env: CliEnv, makeId: (prefix: string) => string): DepositCommonConfig => ({
  schema: clone(COMMON_SCHEMA),
  values: {
    returnUrl: env.callbackUrlDeposit || 'https://example.com/deposit-return',
  },
});

type DepositChannelCommonValues = Pick<DepositCommonValues, 'productNo' | 'amount' | 'currencyCode'> &
  Partial<Pick<DepositCommonValues, 'returnUrl'>>;

type LokiIntercardChannel = Extract<DepositChannel, `loki-intercard-${string}`>;
type GooglePayChannel = Extract<DepositChannel, 'googlepay_usd' | `loki-googlepay-${string}`>;
type ApplePayChannel = Extract<DepositChannel, `loki-applepay-${string}`>;

type DepositFamilyBase = {
  schema: DepositFieldMap;
  values: DepositChannelValues;
};

type DepositFamilyVariant<Channel extends DepositChannel = DepositChannel> = {
  channel: Channel;
  commonValues: DepositChannelCommonValues;
  schema?: DepositFieldMap;
  values?: DepositChannelValues;
};

const isLokiIntercardChannel = (
  channel: DepositChannel,
): channel is LokiIntercardChannel => channel.startsWith('loki-intercard-');

const isGooglePayChannel = (channel: DepositChannel): channel is GooglePayChannel =>
  channel === 'googlepay_usd' || channel.startsWith('loki-googlepay-');

const LOKI_INTERCARD_CHANNELS = DEPOSIT_CHANNELS.filter(isLokiIntercardChannel);
const GOOGLEPAY_CHANNELS = DEPOSIT_CHANNELS.filter(isGooglePayChannel);

const assertFamilyCatalogComplete = <FamilyChannel extends string>(
  familyName: string,
  expectedChannels: readonly FamilyChannel[],
  actualChannels: readonly string[],
): void => {
  const expectedChannelSet = new Set<string>(expectedChannels);
  const actualChannelSet = new Set(actualChannels);
  const missingChannels = expectedChannels.filter((channel) => !actualChannelSet.has(channel));
  const unexpectedChannels = actualChannels.filter((channel) => !expectedChannelSet.has(channel));

  if (missingChannels.length > 0 || unexpectedChannels.length > 0) {
    throw new TypeError(
      `${familyName} deposit catalog does not match the channel manifest (missing: ${missingChannels.join(', ') || 'none'}; unexpected: ${unexpectedChannels.join(', ') || 'none'})`,
    );
  }
};

const createFamilyChannelConfigs = <FamilyChannel extends DepositChannel>(
  familyName: string,
  expectedChannels: readonly FamilyChannel[],
  base: DepositFamilyBase,
  variants: readonly DepositFamilyVariant<FamilyChannel>[],
): Record<FamilyChannel, DepositChannelConfig> => {
  const configs: Partial<Record<FamilyChannel, DepositChannelConfig>> = {};

  for (const variant of variants) {
    if (configs[variant.channel]) {
      throw new TypeError(`Duplicate ${familyName} deposit variant: ${variant.channel}`);
    }

    configs[variant.channel] = {
      commonValues: clone(variant.commonValues),
      schema: clone(variant.schema ?? base.schema),
      values: clone(variant.values ?? base.values),
    };
  }

  assertFamilyCatalogComplete(
    familyName,
    expectedChannels,
    variants.map(({ channel }) => channel),
  );

  return configs as Record<FamilyChannel, DepositChannelConfig>;
};

const LOKI_INTERCARD_SHOPPER_EMAIL = 'test@example.com';

const LOKI_INTERCARD_FAMILY: DepositFamilyBase = {
  schema: EMAIL_COLLECT_SCHEMA,
  values: {
    payment_order: {
      collect: {
        shopper_email: LOKI_INTERCARD_SHOPPER_EMAIL,
      },
    },
  },
};

const LOKI_INTERCARD_SGD_VALUES: DepositChannelValues = {
  payment_order: {
    collect: {
      product_name: 'Test Order',
      product_detail: 'Test order',
      shopper_email: LOKI_INTERCARD_SHOPPER_EMAIL,
      origin: 'https://merchant.example.com',
    },
  },
};

const LOKI_INTERCARD_VARIANTS = [
  {
    channel: 'loki-intercard-usd',
    commonValues: { productNo: 'DEP-LOKI-INTERCARDMY-USD', amount: '10.00', currencyCode: 'USD' },
  },
  {
    channel: 'loki-intercard-sg-usd',
    commonValues: { productNo: 'DEP-LOKI-INTERCARDSG-USD', amount: '10.00', currencyCode: 'USD' },
  },
  {
    channel: 'loki-intercard-sg-sgd',
    commonValues: { productNo: 'DEP-LOKI-INTERCARD-SGD', amount: '10.00', currencyCode: 'SGD' },
    schema: LOKI_INTERCARD_SGD_SCHEMA,
    values: LOKI_INTERCARD_SGD_VALUES,
  },
  {
    channel: 'loki-intercard-vn-usd',
    commonValues: { productNo: 'DEP-LOKI-INTERCARDVN-USD', amount: '10.00', currencyCode: 'USD' },
  },
  {
    channel: 'loki-intercard-th-usd',
    commonValues: { productNo: 'DEP-LOKI-INTERCARDTH-USD', amount: '10.00', currencyCode: 'USD' },
  },
  {
    channel: 'loki-intercard-ph-usd',
    commonValues: { productNo: 'DEP-LOKI-INTERCARDPH-USD', amount: '10.00', currencyCode: 'USD' },
  },
  {
    channel: 'loki-intercard-id-usd',
    commonValues: { productNo: 'DEP-LOKI-INTERCARDID-USD', amount: '10.00', currencyCode: 'USD' },
  },
  {
    channel: 'loki-intercard-hk-usd',
    commonValues: { productNo: 'DEP-LOKI-INTERCARDHK-USD', amount: '10.00', currencyCode: 'USD' },
  },
] satisfies readonly DepositFamilyVariant<LokiIntercardChannel>[];

const GOOGLEPAY_FAMILY: DepositFamilyBase = {
  schema: {},
  values: {},
};

const GOOGLEPAY_VARIANTS = [
  {
    channel: 'googlepay_usd',
    commonValues: { productNo: 'DEP-LOKI-GOOGLEPAY-USD', amount: '10.00', currencyCode: 'USD' },
  },
  {
    channel: 'loki-googlepay-my-usd',
    commonValues: { productNo: 'DEP-LOKI-GOOGLEPAYMY-USD', amount: '10.00', currencyCode: 'USD' },
  },
  {
    channel: 'loki-googlepay-sg-usd',
    commonValues: { productNo: 'DEP-LOKI-GOOGLEPAYSG-USD', amount: '10.00', currencyCode: 'USD' },
  },
  {
    channel: 'loki-googlepay-vn-usd',
    commonValues: { productNo: 'DEP-LOKI-GOOGLEPAYVN-USD', amount: '10.00', currencyCode: 'USD' },
  },
  {
    channel: 'loki-googlepay-th-usd',
    commonValues: { productNo: 'DEP-LOKI-GOOGLEPAYTH-USD', amount: '10.00', currencyCode: 'USD' },
  },
  {
    channel: 'loki-googlepay-ph-usd',
    commonValues: { productNo: 'DEP-LOKI-GOOGLEPAYPH-USD', amount: '10.00', currencyCode: 'USD' },
  },
  {
    channel: 'loki-googlepay-id-usd',
    commonValues: { productNo: 'DEP-LOKI-GOOGLEPAYID-USD', amount: '10.00', currencyCode: 'USD' },
  },
  {
    channel: 'loki-googlepay-hk-usd',
    commonValues: { productNo: 'DEP-LOKI-GOOGLEPAYHK-USD', amount: '10.00', currencyCode: 'USD' },
  },
  {
    channel: 'loki-googlepay-jp-jpy',
    commonValues: { productNo: 'DEP-LOKI-GOOGLEPAYJP-JPY', amount: '100', currencyCode: 'JPY' },
    schema: GOOGLEPAY_JP_SCHEMA,
    values: {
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
  },
] satisfies readonly DepositFamilyVariant<GooglePayChannel>[];

type ApplePayCollectValues = Record<string, string>;

type ApplePayPaymentOrderValues = {
  collect: ApplePayCollectValues;
  [key: string]: unknown;
};

type ApplePayValues = {
  checkout_url_type: string;
  payment_order: ApplePayPaymentOrderValues;
  [key: string]: unknown;
};

type ApplePayValuesOverride = {
  payment_order: {
    collect: {
      product_name: string;
      telephone_number: string;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
  [key: string]: unknown;
};

type ApplePayVariant = Omit<DepositFamilyVariant<ApplePayChannel>, 'channel' | 'schema' | 'values'> & {
  values: ApplePayValuesOverride;
};

const APPLEPAY_FAMILY_VALUES: ApplePayValues = {
  checkout_url_type: 'direct',
  payment_order: {
    collect: {
      product_detail: 'Test order for %s',
      shopper_reference: 'shopper-test-001',
      shopper_email: 'shopper@example.com',
      origin: 'https://merchant.example.com',
    },
  },
};

const APPLEPAY_FAMILY: DepositFamilyBase = {
  schema: APPLEPAY_SCHEMA,
  values: APPLEPAY_FAMILY_VALUES,
};

const APPLEPAY_VARIANTS = {
  'loki-applepay-usd': {
    commonValues: { productNo: 'DEP-LOKI-APPLEPAY-USD', amount: '10.00', currencyCode: 'USD' },
    values: {
      payment_order: { collect: { product_name: 'Apple Pay USD Test', telephone_number: '+14155550100' } },
    },
  },
  'loki-applepay-my-usd': {
    commonValues: { productNo: 'DEP-LOKI-APPLEPAYMY-USD', amount: '10.00', currencyCode: 'USD' },
    values: {
      payment_order: { collect: { product_name: 'Apple Pay Malaysia Test', telephone_number: '+60123456789' } },
    },
  },
  'loki-applepay-ph-usd': {
    commonValues: { productNo: 'DEP-LOKI-APPLEPAYPH-USD', amount: '10.00', currencyCode: 'USD' },
    values: {
      payment_order: { collect: { product_name: 'Apple Pay Philippines Test', telephone_number: '+639123456789' } },
    },
  },
  'loki-applepay-sg-usd': {
    commonValues: { productNo: 'DEP-LOKI-APPLEPAYSG-USD', amount: '10.00', currencyCode: 'USD' },
    values: {
      payment_order: { collect: { product_name: 'Apple Pay Singapore Test', telephone_number: '+6591234567' } },
    },
  },
  'loki-applepay-th-usd': {
    commonValues: { productNo: 'DEP-LOKI-APPLEPAYTH-USD', amount: '10.00', currencyCode: 'USD' },
    values: {
      payment_order: { collect: { product_name: 'Apple Pay Thailand Test', telephone_number: '+66812345678' } },
    },
  },
  'loki-applepay-vn-usd': {
    commonValues: { productNo: 'DEP-LOKI-APPLEPAYVN-USD', amount: '10.00', currencyCode: 'USD' },
    values: {
      payment_order: { collect: { product_name: 'Apple Pay Vietnam Test', telephone_number: '+84912345678' } },
    },
  },
  'loki-applepay-hk-usd': {
    commonValues: { productNo: 'DEP-LOKI-APPLEPAYHK-USD', amount: '10.00', currencyCode: 'USD' },
    values: {
      payment_order: { collect: { product_name: 'Apple Pay Hong Kong Test', telephone_number: '+85291234567' } },
    },
  },
  'loki-applepay-id-usd': {
    commonValues: { productNo: 'DEP-LOKI-APPLEPAYID-USD', amount: '10.00', currencyCode: 'USD' },
    values: {
      payment_order: { collect: { product_name: 'Apple Pay Indonesia Test', telephone_number: '+6281234567890' } },
    },
  },
  'loki-applepay-jp-jpy': {
    commonValues: { productNo: 'DEP-LOKI-APPLEPAYJP-JPY', amount: '100', currencyCode: 'JPY' },
    values: {
      payment_order: { collect: { product_name: 'Apple Pay Japan Test', telephone_number: '+819012345678' } },
    },
  },
} satisfies Record<ApplePayChannel, ApplePayVariant>;

const composeApplePayValues = (variant: ApplePayVariant): DepositChannelValues => {
  const familyBaseValues = clone(APPLEPAY_FAMILY_VALUES);
  const variantValues = clone(variant.values);
  const { payment_order: variantPaymentOrder, ...variantTopLevelValues } = variantValues;
  const { collect: variantCollect, ...variantPaymentOrderValues } = variantPaymentOrder ?? {};

  return {
    ...familyBaseValues,
    ...variantTopLevelValues,
    payment_order: {
      ...familyBaseValues.payment_order,
      ...variantPaymentOrderValues,
      collect: {
        ...familyBaseValues.payment_order.collect,
        ...variantCollect,
      },
    },
  };
};

const isApplePayChannel = (channel: DepositChannel): channel is ApplePayChannel =>
  channel.startsWith('loki-applepay-');

const createApplePayChannelConfigs = (): Record<ApplePayChannel, DepositChannelConfig> => {
  const manifestChannels = DEPOSIT_CHANNELS.filter(isApplePayChannel);
  assertFamilyCatalogComplete('Apple Pay', manifestChannels, Object.keys(APPLEPAY_VARIANTS));

  return Object.fromEntries(
    manifestChannels.map((channel) => {
      const variant = APPLEPAY_VARIANTS[channel];

      return [
        channel,
        {
          commonValues: clone(variant.commonValues),
          schema: clone(APPLEPAY_FAMILY.schema),
          values: composeApplePayValues(variant),
        },
      ] as const;
    }),
  );
};

const createLokiIntercardChannelConfigs = (): Record<LokiIntercardChannel, DepositChannelConfig> =>
  createFamilyChannelConfigs(
    'Loki international card',
    LOKI_INTERCARD_CHANNELS,
    LOKI_INTERCARD_FAMILY,
    LOKI_INTERCARD_VARIANTS,
  );

const createGooglePayChannelConfigs = (): Record<GooglePayChannel, DepositChannelConfig> =>
  createFamilyChannelConfigs('Google Pay', GOOGLEPAY_CHANNELS, GOOGLEPAY_FAMILY, GOOGLEPAY_VARIANTS);

const getSeedChannelConfigs = (env: CliEnv): Record<DepositChannel, DepositChannelConfig> => ({
  ...createLokiIntercardChannelConfigs(),
  ...createGooglePayChannelConfigs(),
  ...createApplePayChannelConfigs(),
  southafrica_cards: {
    commonValues: {
      productNo: env.depositSouthAfricaCardsProductNo,
      amount: '99.00',
      currencyCode: 'USD',
    },
    schema: clone(SOUTH_AFRICA_SCHEMA),
    values: {
      payment_order: {
        collect: {
          country_code: 'US',
          product_detail: 'Collect order for %s',
          product_name: 'Hugo industry',
          shopper_reference: 'CUSTOMER_001',
          origin: 'https://www.amazon.com/',
        },
      },
    },
  },
  linepay: {
    commonValues: {
      productNo: 'DEP-LINEPAY_ONLINE-ONLINE-TWD',
      amount: '100',
      currencyCode: 'TWD',
    },
    schema: clone(LINEPAY_SCHEMA),
    values: {
      checkout_url_type: 'direct',
      payment_order: {
        linepay_online: {
          confirm_url: 'https://merchant.example.com/linepay/confirm?merchant_ref=M-ORDER-LINEPAY-000001',
          cancel_url: 'https://merchant.example.com/linepay/cancel?merchant_ref=M-ORDER-LINEPAY-000001',
          packages: [
            {
              id: 'pkg-1',
              name: 'Default Package',
              amount: '100',
              products: [{ id: 'SKU-001', name: 'Sample Item', quantity: 1, price: '100' }],
            },
          ],
        },
      },
    },
  },
  linepay_invoice: {
    commonValues: {
      productNo: 'DEP-LINEPAY_ONLINE-ONLINE-TWD',
      amount: '120',
      currencyCode: 'TWD',
    },
    schema: clone(LINEPAY_INVOICE_SCHEMA),
    values: {
      checkout_url_type: 'direct',
      issue_invoice: true,
      payment_order: {
        linepay_online: {
          confirm_url: 'https://merchant.example.com/linepay/confirm?merchant_ref=M-ORDER-LINEPAY-INV-000001',
          cancel_url: 'https://merchant.example.com/linepay/cancel?merchant_ref=M-ORDER-LINEPAY-INV-000001',
          packages: [
            {
              id: 'pkg-1',
              name: 'Default Package',
              amount: '120',
              products: [{ id: 'SKU-001', name: 'Sample Item', quantity: 1, price: '120' }],
            },
          ],
        },
      },
      invoice: {
        relate_number: 'INV-20250101-000123',
        print: '0',
        donation: '0',
        tax_type: '1',
        sales_amount: '120',
        inv_type: '07',
        vat: '1',
        customer_email: 'buyer@example.com',
        items: [
          {
            item_seq: '1',
            item_name: 'Sample Item',
            item_count: '1',
            item_word: '件',
            item_price: '120',
            item_amount: '120',
          },
        ],
      },
    },
  },
  inr_upi: {
    commonValues: {
      productNo: 'DEP-EC-UPI-INR',
      amount: '100.00',
      currencyCode: 'INR',
    },
    schema: clone(UPI_SCHEMA),
    values: {
      checkout_url_type: 'direct',
    },
  },
  bdt_worldpay: {
    commonValues: {
      productNo: 'DEP-WORLDPAY-bkash-BDT',
      amount: '100.00',
      currencyCode: 'BDT',
    },
    schema: clone(WORLDPAY_SCHEMA),
    values: {
      payment_order: {
        worldpay: {
          payer_key: 'PAYER-001',
          payer_name: 'Amy',
        },
      },
    },
  },
  co_bank_transfer: {
    commonValues: {
      productNo: 'DEP-SINGLEPAYMENT-BANKTRANSFERCO-COP',
      amount: '1000',
      currencyCode: 'COP',
    },
    schema: clone(CO_BANK_TRANSFER_SCHEMA),
    values: {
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
  },
  co_cash: {
    commonValues: {
      productNo: 'DEP-SINGLEPAYMENT-CASHCO-COP',
      amount: '1000',
      currencyCode: 'COP',
    },
    schema: clone(CO_CASH_SCHEMA),
    values: {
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
  },
  co_nequi: {
    commonValues: {
      productNo: 'DEP-SINGLEPAYMENT-NEQUICO-COP',
      amount: '1000',
      currencyCode: 'COP',
    },
    schema: clone(CO_NEQUI_SCHEMA),
    values: {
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
  },
  co_nequi_usd: {
    commonValues: {
      productNo: 'DEP-FUTUREPAY_COLLECT-CONEQUICO-USD',
      amount: '10.00',
      currencyCode: 'USD',
    },
    schema: clone(EMPTY_COLLECT_SCHEMA),
    values: {
      payment_order: {
        collect: {},
      },
    },
  },
  co_nequi_usd2: {
    commonValues: {
      productNo: 'DEP-SINGLEPAYMENT-NEQUICO-USD',
      amount: '10.00',
      currencyCode: 'USD',
    },
    schema: clone(CO_NEQUI_SCHEMA),
    values: {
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
  },
  co_pse: {
    commonValues: {
      productNo: 'DEP-SINGLEPAYMENT-PSECO-COP',
      amount: '1000',
      currencyCode: 'COP',
    },
    schema: clone(CO_PSE_SCHEMA),
    values: {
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
  },
  co_pse_usd: {
    commonValues: {
      productNo: 'DEP-SINGLEPAYMENT-PSECO-USD',
      amount: '10.00',
      currencyCode: 'USD',
    },
    schema: clone(CO_PSE_SCHEMA),
    values: {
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
  },
  skrill_usd: {
    commonValues: {
      productNo: 'DEP-FUTUREPAY_COLLECT-SKRILL-USD',
      amount: '10.00',
      currencyCode: 'USD',
    },
    schema: clone(SKRILL_SCHEMA),
    values: {
      payment_order: {
        collect: {
          shopper_email: 'payer@example.com',
          holder_name: 'Jane Doe',
        },
      },
    },
  },
  affirm_usd: {
    commonValues: {
      productNo: 'DEP-GENERAL-AFFIRM-USD',
      amount: '50.00',
      currencyCode: 'USD',
    },
    schema: clone(SKRILL_SCHEMA),
    values: {
      payment_order: {
        collect: {
          shopper_email: 'payer@example.com',
          holder_name: 'Jane Doe',
        },
      },
    },
  },
  th_rabbit_linepay: {
    commonValues: {
      productNo: 'DEP-SINGLEPAYMENT-RABBITLINEPAY-THB',
      amount: '100.00',
      currencyCode: 'THB',
    },
    schema: clone(TH_RABBIT_SCHEMA),
    values: {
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
  },
  th_rabbit_linepay_usd: {
    commonValues: {
      productNo: 'DEP-SINGLEPAYMENT-RABBITLINEPAY-USD',
      amount: '100.00',
      currencyCode: 'USD',
    },
    schema: clone(TH_RABBIT_SCHEMA),
    values: {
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
  },
  th_rabbit_linepay_usd2: {
    commonValues: {
      productNo: 'DEP-FUTUREPAY_COLLECT-RABBITLINEPAY-USD',
      amount: '100.00',
      currencyCode: 'USD',
    },
    schema: clone(TH_RABBIT_SCHEMA),
    values: {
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
  },
  th_kplus_usd: {
    commonValues: {
      productNo: 'DEP-SINGLEPAYMENT-KPLUS-USD',
      amount: '45.00',
      currencyCode: 'USD',
    },
    schema: clone(KPLUS_SCHEMA),
    values: {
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
  },
  th_tmn_usd: {
    commonValues: {
      productNo: 'DEP-SINGLEPAYMENT-TMN-USD',
      amount: '100.00',
      currencyCode: 'USD',
    },
    schema: clone(TMN_SCHEMA),
    values: {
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
  },
  my_tng: {
    commonValues: {
      productNo: 'DEP-SINGLEPAYMENT-TNG-MYR',
      amount: '45.00',
      currencyCode: 'MYR',
    },
    schema: clone(TNG_SCHEMA),
    values: {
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
  },
  my_tng_usd: {
    commonValues: {
      productNo: 'DEP-SINGLEPAYMENT-TNG-USD',
      amount: '45.00',
      currencyCode: 'USD',
    },
    schema: clone(TNG_SCHEMA),
    values: {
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
  },
  my_boost_usd: {
    commonValues: {
      productNo: 'DEP-SINGLEPAYMENT-BOOST-USD',
      amount: '45.00',
      currencyCode: 'USD',
    },
    schema: clone(BOOST_SCHEMA),
    values: {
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
  },
  my_tng_usd2: {
    commonValues: {
      productNo: 'DEP-FUTUREPAY_COLLECT-TNG-USD',
      amount: '45.00',
      currencyCode: 'USD',
    },
    schema: clone(TNG_SCHEMA),
    values: {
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
  },
  my_fpx_usd: {
    commonValues: {
      productNo: 'DEP-FUTUREPAY_COLLECT-FPX-USD',
      amount: '10.00',
      currencyCode: 'USD',
    },
    schema: clone(FPX_SCHEMA),
    values: {
      payment_order: {
        collect: {
          shopper_email: 'customer@example.com',
          telephone_number: '60123456789',
          product_name: 'Bank Transfer Checkout',
        },
      },
    },
  },
  mx_spei_usd: {
    commonValues: {
      productNo: 'DEP-FUTUREPAY_COLLECT-SPEI-USD',
      amount: '10.00',
      currencyCode: 'USD',
    },
    schema: clone(SPEI_SCHEMA),
    values: {
      payment_order: {
        collect: {
          shopper_email: 'spei-test@example.com',
          country_code: 'MX',
        },
      },
    },
  },
  international_credit_cards: {
    commonValues: {
      productNo: 'DEP-FUTUREPAY_COLLECT-COLLECT-USD',
      amount: '99.99',
      currencyCode: 'USD',
    },
    schema: clone(SOUTH_AFRICA_SCHEMA),
    values: {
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
  },
  'keypay-intercard-usd': {
    commonValues: {
      productNo: 'DEP-GENERAL-INTERCARD-USD',
      amount: '10.00',
      currencyCode: 'USD',
    },
    schema: clone(KEYPAY_INTERCARD_SCHEMA),
    values: {
      payment_order: {
        collect: {
          product_name: 'Intercard test order',
          product_detail: 'Test order %s',
        },
      },
    },
  },
  'keypay-intercard-hkd': {
    commonValues: {
      productNo: 'DEP-GENERAL-INTERCARD-HKD',
      amount: '10.00',
      currencyCode: 'HKD',
      returnUrl: 'https://merchant.example.com/deposit/callback',
    },
    schema: clone(KEYPAY_INTERCARD_SCHEMA),
    values: {
      payment_order: {
        collect: {
          product_name: 'Intercard test order',
          product_detail: 'Test order %s',
        },
      },
    },
  },
  pix_brl: {
    commonValues: {
      productNo: 'DEP-FUTUREPAY_COLLECT-PIX-USD',
      amount: '12.34',
      currencyCode: 'BRL',
    },
    schema: clone(PIX_SCHEMA),
    values: {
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
  },
  id_dana_usd: {
    commonValues: {
      productNo: 'DEP-SINGLEPAYMENT-DANA-USD',
      amount: '10.00',
      currencyCode: 'USD',
    },
    schema: clone(DANA_SCHEMA),
    values: {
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
  },
  duitnowqr_usd: {
    commonValues: {
      productNo: 'DEP-FUTUREPAY_COLLECT-DUITNOWQR-USD',
      amount: '10.00',
      currencyCode: 'USD',
    },
    schema: clone(DUITNOW_QR_SCHEMA),
    values: {
      payment_order: {
        collect: {
          shopper_email: 'customer@example.com',
          telephone_number: '60321414552',
          product_name: 'QR Checkout',
        },
      },
    },
  },
  cashapp_usd: {
    commonValues: {
      productNo: 'DEP-FUTUREPAY_COLLECT-CASHAPP-USD',
      amount: '10.00',
      currencyCode: 'USD',
    },
    schema: clone(EMPTY_COLLECT_SCHEMA),
    values: { payment_order: { collect: {} } },
  },
  gcash_usd: {
    commonValues: {
      productNo: 'DEP-FUTUREPAY_COLLECT-GCASHPH-USD',
      amount: '10.00',
      currencyCode: 'USD',
    },
    schema: {},
    values: {},
  },
  'JCB-USD': {
    commonValues: { productNo: 'DEP-FUTUREPAY_COLLECT-GENERALJCBCOLLECT-USD', amount: '99.99', currencyCode: 'USD' },
    schema: clone(JCB_SCHEMA),
    values: { payment_order: { collect: { country_code: 'US', product_detail: 'Collect order for %s', product_name: 'JCB for USD', shopper_reference: 'CUSTOMER_001', origin: 'merchant.example.com' } } },
  },
  'JCB-JPY': {
    commonValues: { productNo: 'DEP-FUTUREPAY_COLLECT-GENERALJCBCOLLECT-JPY', amount: '1000', currencyCode: 'JPY' },
    schema: clone(JCB_SCHEMA),
    values: { payment_order: { collect: { country_code: 'JP', product_detail: 'Collect order for %s', product_name: 'JCB for JPY', shopper_reference: 'CUSTOMER_001', origin: 'merchant.example.com' } } },
  },
  'PAYPAY-JPY': {
    commonValues: { productNo: 'DEP-FUTUREPAY_COLLECT-PAYPAY-JPY', amount: '1000', currencyCode: 'JPY' },
    schema: clone(EMPTY_COLLECT_SCHEMA),
    values: { payment_order: { collect: {} } },
  },
  'ALIPAY-CNY': {
    commonValues: { productNo: 'DEP-FUTUREPAY_COLLECT-ALIPAYCN-CNY', amount: '188.00', currencyCode: 'CNY' },
    schema: clone(SIMPLE_COLLECT_SCHEMA),
    values: { payment_order: { collect: { country_code: 'CN', product_detail: 'Collect order for %s', product_name: 'aliPay for CNY' } } },
  },
  'ALIPAY-HKD': {
    commonValues: { productNo: 'DEP-FUTUREPAY_COLLECT-ALIPAYHK-HKD', amount: '188.00', currencyCode: 'HKD' },
    schema: clone(SIMPLE_COLLECT_SCHEMA),
    values: { payment_order: { collect: { country_code: 'HK', product_detail: 'Collect order for %s', product_name: 'aliPay for HKD' } } },
  },
  'ALIPAYCN-USD': {
    commonValues: { productNo: 'DEP-FUTUREPAY_COLLECT-ALIPAYCN-USD', amount: '10.00', currencyCode: 'USD' },
    schema: {},
    values: {},
  },
  'ALIPAYHK-USD': {
    commonValues: { productNo: 'DEP-FUTUREPAY_COLLECT-ALIPAYHK-USD', amount: '10.00', currencyCode: 'USD' },
    schema: {},
    values: {},
  },
  'ALIPAY-8000': { commonValues: { productNo: 'DEP-HONGYUNPAY-ALIPAY8000-CNY', amount: '100.00', currencyCode: 'CNY' }, schema: {}, values: {} },
  'ALIPAY-6014': { commonValues: { productNo: 'DEP-HONGYUNPAY-ALIPAY6014-CNY', amount: '120.00', currencyCode: 'CNY' }, schema: {}, values: {} },
  'ALIPAY-6014-USD': { commonValues: { productNo: 'DEP-HONGYUNPAY-ALIPAY6014-USD', amount: '120.00', currencyCode: 'USD' }, schema: {}, values: {} },
  'WECHAT-6013': { commonValues: { productNo: 'DEP-HONGYUNPAY-WECHAT6013-CNY', amount: '10.00', currencyCode: 'CNY' }, schema: {}, values: {} },
  'WECHAT-6038': { commonValues: { productNo: 'DEP-HONGYUNPAY-WECHAT6038-CNY', amount: '10.00', currencyCode: 'CNY' }, schema: {}, values: {} },
  'WECHAT-6016': { commonValues: { productNo: 'DEP-HONGYUNPAY-WECHAT6016-CNY', amount: '150.00', currencyCode: 'CNY' }, schema: {}, values: {} },
  'WECHAT-6016-USD': { commonValues: { productNo: 'DEP-HONGYUNPAY-WECHAT6016-USD', amount: '100.00', currencyCode: 'USD' }, schema: {}, values: {} },
  'cmoney-intercard': {
    commonValues: { productNo: 'DEP-CMONEY-INTERCARD-USD', amount: '100.00', currencyCode: 'USD' },
    schema: {},
    values: {},
  },
  'ez-intercard-usd': {
    commonValues: { productNo: 'DEP-EZPAY-INTERCARD-USD', amount: '99.99', currencyCode: 'USD' },
    schema: clone(EZ_INTERCARD_SCHEMA),
    values: {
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
  },
  'ez-intercard-hkd': {
    commonValues: { productNo: 'DEP-EZPAY-INTERCARD-HKD', amount: '121.00', currencyCode: 'HKD' },
    schema: clone(EZ_INTERCARD_SCHEMA),
    values: {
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
  },
  'ez-intercard-jpy': {
    commonValues: { productNo: 'DEP-EZPAY-INTERCARD-JPY', amount: '1000', currencyCode: 'JPY' },
    schema: clone(EZ_INTERCARD_SCHEMA),
    values: {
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
  },
  'ezpay-upop-hkd': {
    commonValues: { productNo: 'DEP-EZPAY-UPOP-HKD', amount: '10.00', currencyCode: 'HKD' },
    schema: {},
    values: {},
  },
  'ezpay-upop-cny': {
    commonValues: { productNo: 'DEP-EZPAY-UPOP-CNY', amount: '10.00', currencyCode: 'CNY' },
    schema: {},
    values: {},
  },
  'ezpay-upop-usd': {
    commonValues: { productNo: 'DEP-EZPAY-UPOP-USD', amount: '10.00', currencyCode: 'USD' },
    schema: {},
    values: {},
  },
  'ezpay-alipaycn-hkd': {
    commonValues: { productNo: 'DEP-EZPAY-ALIPAYCN-HKD', amount: '10.00', currencyCode: 'HKD' },
    schema: {},
    values: {},
  },
  'ezpay-alipaycn-usd': {
    commonValues: { productNo: 'DEP-EZPAY-ALIPAYCN-USD', amount: '10.00', currencyCode: 'USD' },
    schema: {},
    values: {},
  },
  'ezpay-alipayhk-hkd': {
    commonValues: { productNo: 'DEP-EZPAY-ALIPAYHK-HKD', amount: '10.00', currencyCode: 'HKD' },
    schema: {},
    values: {},
  },
  'ezpay-alipayhk-usd': {
    commonValues: { productNo: 'DEP-EZPAY-ALIPAYHK-USD', amount: '10.00', currencyCode: 'USD' },
    schema: {},
    values: {},
  },
  'ezpay-wxh5-hkd': {
    commonValues: { productNo: 'DEP-EZPAY-WXH5-HKD', amount: '10.00', currencyCode: 'HKD' },
    schema: {},
    values: {},
  },
  'ezpay-wxh5-cny': {
    commonValues: { productNo: 'DEP-EZPAY-WXH5-CNY', amount: '10.00', currencyCode: 'CNY' },
    schema: {},
    values: {},
  },
  'ezpay-wxh5-usd': {
    commonValues: { productNo: 'DEP-EZPAY-WXH5-USD', amount: '10.00', currencyCode: 'USD' },
    schema: {},
    values: {},
  },
  'ezpay-wxqr-hkd': {
    commonValues: { productNo: 'DEP-EZPAY-WXQR-HKD', amount: '10.00', currencyCode: 'HKD' },
    schema: {},
    values: {},
  },
  'ezpay-wxqr-cny': {
    commonValues: { productNo: 'DEP-EZPAY-WXQR-CNY', amount: '10.00', currencyCode: 'CNY' },
    schema: {},
    values: {},
  },
  'ezpay-wxqr-usd': {
    commonValues: { productNo: 'DEP-EZPAY-WXQR-USD', amount: '10.00', currencyCode: 'USD' },
    schema: {},
    values: {},
  },
});

export const createSeedDepositPresets = (
  env: CliEnv,
  makeId: (prefix: string) => string,
): DepositPresetStore => ({
  common: getSeedCommonConfig(env, makeId),
  channels: getSeedChannelConfigs(env),
});

const COMMON_VALUE_KEYS = ['returnUrl'] as const;
const CHANNEL_COMMON_KEYS = ['productNo', 'amount', 'currencyCode'] as const;
type ChannelCommonKey = (typeof CHANNEL_COMMON_KEYS)[number] | 'returnUrl';

const NON_PERSISTED_CHANNEL_COMMON_KEYS: Partial<Record<DepositChannel, readonly ChannelCommonKey[]>> = {
  pix_brl: ['amount'],
};

const normalizeCommonValues = (
  source: Partial<DepositCommonValues>,
  fallback: Partial<DepositCommonValues>,
): Partial<DepositCommonValues> => ({
  returnUrl: source.returnUrl || fallback.returnUrl,
});

const normalizeChannelCommonValues = (
  source: Partial<DepositCommonValues>,
  fallback: Partial<DepositCommonValues>,
): Partial<DepositCommonValues> => {
  const returnUrl = source.returnUrl || fallback.returnUrl;

  return {
    productNo: source.productNo || fallback.productNo,
    amount: source.amount || fallback.amount,
    currencyCode: source.currencyCode || fallback.currencyCode,
    ...(returnUrl ? { returnUrl } : {}),
  };
};

const normalizeCommonConfig = (
  source: Partial<DepositCommonConfig>,
  seed: DepositCommonConfig,
): DepositCommonConfig => ({
  schema: seed.schema,
  values: normalizeCommonValues(source.values || {}, seed.values),
});

const normalizeChannelConfig = (
  source: Partial<DepositChannelConfig>,
  seed: DepositChannelConfig,
): DepositChannelConfig => ({
  commonValues: normalizeChannelCommonValues(source.commonValues || {}, seed.commonValues),
  schema: (source.schema as DepositFieldMap) || seed.schema,
  values: source.values
    ? clone(stripTransientMerchantReferenceKeys(source.values))
    : clone(seed.values),
});

export const normalizeDepositPresets = (
  source: DepositPresetSource,
  env: CliEnv,
  makeId: (prefix: string) => string,
): DepositPresetStore => {
  const seed = createSeedDepositPresets(env, makeId);

  return {
    common: normalizeCommonConfig(source.common || {}, seed.common),
    channels: DEPOSIT_CHANNELS.reduce((accumulator, channel) => {
      accumulator[channel] = normalizeChannelConfig(source.channels?.[channel] || {}, seed.channels[channel]);
      return accumulator;
    }, {} as Record<DepositChannel, DepositChannelConfig>),
  };
};

const buildFormValues = (
  channel: DepositChannel,
  store: DepositPresetStore,
): DepositFormValues => ({
  channel,
  commonValues: {
    productNo: store.channels[channel].commonValues.productNo || '',
    amount: store.channels[channel].commonValues.amount || '',
    currencyCode: store.channels[channel].commonValues.currencyCode || '',
    returnUrl: store.channels[channel].commonValues.returnUrl || store.common.values.returnUrl || '',
  },
  channelValues: clone(store.channels[channel].values),
});

export const toDepositDefaultsResponse = (
  channel: DepositChannel,
  env: CliEnv,
  store: DepositPresetStore,
): DepositDefaultsResponse => ({
  apiKey: resolveDepositApiKey(env, channel),
  availableChannels: [...DEPOSIT_CHANNELS],
  channel,
  commonSchema: clone(store.common.schema),
  channelSchema: clone(store.channels[channel].schema),
  form: buildFormValues(channel, store),
});

/**
 * Maps a normalized deposit store to the persistent projection used by storage adapters.
 *
 * @param store Normalized deposit preset store, including legacy compatibility values.
 * @returns Persistent deposit values without the runtime-only merchant reference.
 */
export const toDepositPersistentProjection = (
  store: DepositPresetStore,
): PersistentPresetProjection<DepositChannel> => ({
  commonValues: Object.fromEntries(
    Object.entries(store.common.values).filter(([key]) => key !== 'merchantRef'),
  ),
  channels: Object.fromEntries(
    DEPOSIT_CHANNELS.map((channel) => [
      channel,
      {
        channelCommonValues: clone(stripTransientMerchantReferenceKeys(store.channels[channel].commonValues)),
        channelValues: clone(stripTransientMerchantReferenceKeys(store.channels[channel].values)),
      },
    ]),
  ) as Record<DepositChannel, { channelCommonValues: Record<string, unknown>; channelValues: Record<string, unknown> }>,
});

const getCommonFilePath = (dirPath: string) => join(dirPath, 'common.json');
const getChannelFilePath = (dirPath: string, channel: DepositChannel): string => {
  const manifestEntry = DEPOSIT_CHANNEL_MANIFEST.find((entry) => entry.channel === channel);
  if (!manifestEntry) {
    throw new TypeError(`Unsupported deposit channel: ${channel}`);
  }

  return join(dirPath, 'channels', manifestEntry.presetFile);
};

export const loadDepositPresets = async ({
  dirPath,
  env,
  makeId,
}: {
  dirPath: string;
  env: CliEnv;
  makeId: (prefix: string) => string;
}): Promise<DepositPresetStore> => {
  const seed = createSeedDepositPresets(env, makeId);
  const commonFilePath = getCommonFilePath(dirPath);
  const commonSource = await readValidatedPresetJsonObject<DepositCommonConfig>(
    commonFilePath,
    validateDepositCommonProjection,
  );
  const channels = await Promise.all(
    DEPOSIT_CHANNELS.map(async (channel) => {
      const filePath = getChannelFilePath(dirPath, channel);
      const source = await readValidatedPresetJsonObject<DepositChannelConfig>(
        filePath,
        validateDepositChannelProjection,
      );

      return [channel, source] as const;
    }),
  );

  return normalizeDepositPresets(
    {
      common: commonSource,
      channels: Object.fromEntries(channels) as Record<DepositChannel, DepositChannelConfig>,
    },
    env,
    makeId,
  );
};

export const saveDepositPresets = async ({
  dirPath,
  presets,
}: {
  dirPath: string;
  presets: DepositPresetStore;
}): Promise<void> => {
  const { merchantRef: _merchantRef, ...persistentCommonValues } = presets.common.values;
  await writePresetJsonObject(getCommonFilePath(dirPath), {
    ...presets.common,
    values: persistentCommonValues,
  });

  await Promise.all(
    DEPOSIT_CHANNELS.map((channel) =>
      writePresetJsonObject(getChannelFilePath(dirPath, channel), {
        ...presets.channels[channel],
        commonValues: stripTransientMerchantReferenceKeys(presets.channels[channel].commonValues),
        values: stripTransientMerchantReferenceKeys(presets.channels[channel].values),
      }),
    ),
  );
};

const splitCommonValues = (
  channel: DepositChannel,
  values: DepositCommonValues,
  existingChannelValues: Partial<DepositCommonValues>,
): {
  shared: Partial<DepositCommonValues>;
  channelOwned: Partial<DepositCommonValues>;
} => {
  const nonPersistedKeys = NON_PERSISTED_CHANNEL_COMMON_KEYS[channel] || [];
  const channelOverrideKeys: readonly ChannelCommonKey[] = existingChannelValues.returnUrl
    ? ['returnUrl']
    : [];

  return {
    shared: Object.fromEntries(
      COMMON_VALUE_KEYS
        .filter((key) => !channelOverrideKeys.includes(key))
        .map((key) => [key, values[key]]),
    ) as Partial<DepositCommonValues>,
    channelOwned: Object.fromEntries(
      [...CHANNEL_COMMON_KEYS, ...channelOverrideKeys]
        .filter((key) => !nonPersistedKeys.includes(key))
        .map((key) => [key, values[key]]),
    ) as Partial<DepositCommonValues>,
  };
};

export const updateDepositPreset = async ({
  dirPath,
  channel,
  values,
  env,
  makeId,
}: {
  dirPath: string;
  channel: DepositChannel;
  values: DepositFormValues;
  env: CliEnv;
  makeId: (prefix: string) => string;
}): Promise<DepositPresetStore> => {
  const presets = await loadDepositPresets({ dirPath, env, makeId });
  const splitValues = splitCommonValues(
    channel,
    values.commonValues,
    presets.channels[channel].commonValues,
  );
  const persistentChannelValues = clone(stripTransientMerchantReferenceKeys(values.channelValues));

  presets.common.values = {
    ...presets.common.values,
    ...splitValues.shared,
  };
  presets.channels[channel] = {
    ...presets.channels[channel],
    commonValues: {
      ...presets.channels[channel].commonValues,
      ...splitValues.channelOwned,
    },
    values: persistentChannelValues,
  };

  const { merchantRef: _merchantRef, ...persistentCommonValues } = presets.common.values;
  await writePresetJsonObject(getCommonFilePath(dirPath), {
    ...presets.common,
    values: persistentCommonValues,
  });
  await writePresetJsonObject(getChannelFilePath(dirPath, channel), {
    ...presets.channels[channel],
    commonValues: stripTransientMerchantReferenceKeys(presets.channels[channel].commonValues),
    values: persistentChannelValues,
  });

  return presets;
};
