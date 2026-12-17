import fc from 'fast-check';
import { differs, oracleProperty, pass } from '@tanstack/oracles';
import {
  validateSchemaMap,
  type ValidationSchema,
  type ValidationSchemaMap,
} from '../../src/core/formValidation';

interface ValidationObservation {
  threw: boolean;
  errorReturned: boolean;
  errorMessage: string | undefined;
}

interface InvalidContainerHistory {
  value: unknown;
}

interface ValidationCase {
  name: string;
  schemaMap: ValidationSchemaMap;
  values: Record<string, unknown>;
}

const resultCheckpoint = 'validation result';

const wrongArrayValueArbitrary = fc.oneof(
  fc.string(),
  fc.integer(),
  fc.boolean(),
  fc.dictionary(fc.string(), fc.jsonValue()),
);

const wrongObjectValueArbitrary = fc.oneof(
  fc.string(),
  fc.integer(),
  fc.boolean(),
  fc.array(fc.jsonValue()),
);

const validationObservation = (
  schemaMap: ValidationSchemaMap,
  values: Record<string, unknown>,
): ValidationObservation => {
  try {
    const errorMessage = validateSchemaMap(schemaMap, values);
    return {
      threw: false,
      errorReturned: errorMessage !== undefined,
      errorMessage,
    };
  } catch {
    return { threw: true, errorReturned: false, errorMessage: undefined };
  }
};

const compareValidation = (
  lawId: string,
  observations: ReadonlyArray<{ checkpoint: string; value: unknown }>,
  expected: ValidationObservation,
  difference: string,
  compareMessage = false,
) => {
  const rawActual = observations.find(
    (observation) => observation.checkpoint === resultCheckpoint,
  )?.value;
  const actual =
    compareMessage || rawActual === undefined
      ? rawActual
      : typeof rawActual === 'object' && rawActual !== null
        ? {
            threw: (rawActual as ValidationObservation).threw,
            errorReturned: (rawActual as ValidationObservation).errorReturned,
          }
        : rawActual;
  const comparableExpected = compareMessage
    ? expected
    : { threw: expected.threw, errorReturned: expected.errorReturned };

  return differs(resultCheckpoint, lawId, actual, comparableExpected, difference) ?? pass;
};

const optionalArraySchema: ValidationSchema = {
  kind: 'array',
  required: false,
  itemSchema: { kind: 'text', required: false },
};

const optionalObjectSchema: ValidationSchema = {
  kind: 'object',
  required: false,
  fields: { note: { kind: 'text', required: false } },
};

const invalidArrayLawId = 'form-validation.optional-array-rejects-provided-non-arrays';

oracleProperty<InvalidContainerHistory, ValidationObservation>({
  id: invalidArrayLawId,
  law: {
    statement:
      'For a provided non-null value that is not an array, an optional array field returns a validation error without throwing.',
    authority:
      'Decision by the user in this conversation, 2026-12-17: provided non-null optional array values with the wrong type must return a validation error; omitted fields keep their current behavior.',
    limits:
      'The generated values are JSON-like strings, numbers, booleans, and objects. Null and omitted values are outside this type-mismatch rule.',
  },
  histories: {
    arbitrary: fc.record({ value: wrongArrayValueArbitrary }),
    runs: 25,
    fixedSeeds: [20261217],
    fixed: [
      { name: 'provided string', history: { value: 'packages-marker' } },
      { name: 'provided number', history: { value: 3 } },
      { name: 'provided boolean', history: { value: false } },
      { name: 'provided object', history: { value: { note: 'not-an-array' } } },
    ],
  },
  model: (): ValidationObservation => ({
    threw: false,
    errorReturned: true,
    errorMessage: undefined,
  }),
  driver: (history, observe) => {
    observe(
      resultCheckpoint,
      validationObservation({ packages: optionalArraySchema }, { packages: history.value }),
    );
  },
  check: (_history, observations, expected) =>
    compareValidation(
      invalidArrayLawId,
      observations,
      expected,
      'a provided non-array value was accepted by an optional array field',
    ),
  calibrations: [
    {
      name: 'optional array accepts a provided string',
      law: invalidArrayLawId,
      difference: 'a provided non-array value was accepted',
      history: { fixed: 'provided string' },
      corrupt: (observations) =>
        observations.map((observation) =>
          observation.checkpoint === resultCheckpoint
            ? {
                ...observation,
                value: { threw: false, errorReturned: false, errorMessage: undefined },
              }
            : observation,
        ),
    },
  ],
  owns: ['src/core/formValidation.ts#isContainerTypeMismatch'],
});

const invalidObjectLawId = 'form-validation.optional-object-rejects-provided-non-objects';

oracleProperty<InvalidContainerHistory, ValidationObservation>({
  id: invalidObjectLawId,
  law: {
    statement:
      'For a provided non-null value that is not an object record, an optional object field with optional children returns a validation error without throwing.',
    authority:
      'Decision by the user in this conversation, 2026-12-17: provided non-null optional object values with the wrong type must return a validation error.',
    limits:
      'The generated values are JSON-like strings, numbers, booleans, and arrays. Null and omitted values are outside this type-mismatch rule. Optional children make the parent type mismatch observable without relying on a child-required error.',
  },
  histories: {
    arbitrary: fc.record({ value: wrongObjectValueArbitrary }),
    runs: 25,
    fixedSeeds: [20261217],
    fixed: [
      { name: 'provided string', history: { value: 'details-marker' } },
      { name: 'provided number', history: { value: 3 } },
      { name: 'provided boolean', history: { value: false } },
      { name: 'provided array', history: { value: ['not-an-object-record'] } },
    ],
  },
  model: (): ValidationObservation => ({
    threw: false,
    errorReturned: true,
    errorMessage: undefined,
  }),
  driver: (history, observe) => {
    observe(
      resultCheckpoint,
      validationObservation({ details: optionalObjectSchema }, { details: history.value }),
    );
  },
  check: (_history, observations, expected) =>
    compareValidation(
      invalidObjectLawId,
      observations,
      expected,
      'a provided non-object value was accepted by an optional object field',
    ),
  calibrations: [
    {
      name: 'optional object accepts a provided string',
      law: invalidObjectLawId,
      difference: 'a provided non-object value was accepted',
      history: { fixed: 'provided string' },
      corrupt: (observations) =>
        observations.map((observation) =>
          observation.checkpoint === resultCheckpoint
            ? {
                ...observation,
                value: { threw: false, errorReturned: false, errorMessage: undefined },
              }
            : observation,
        ),
    },
  ],
  owns: ['src/core/formValidation.ts#isContainerTypeMismatch'],
});

const successfulCases: ReadonlyArray<ValidationCase> = [
  {
    name: 'valid optional array with a required text item',
    schemaMap: {
      packages: {
        kind: 'array',
        required: false,
        itemSchema: { kind: 'text', required: true },
      },
    },
    values: { packages: ['package-1'] },
  },
  {
    name: 'omitted optional array',
    schemaMap: { packages: optionalArraySchema },
    values: {},
  },
  {
    name: 'valid optional object with a required text child',
    schemaMap: {
      details: {
        kind: 'object',
        required: false,
        fields: { label: { kind: 'text', required: true } },
      },
    },
    values: { details: { label: 'valid-label' } },
  },
  {
    name: 'omitted optional object with optional child',
    schemaMap: { details: optionalObjectSchema },
    values: {},
  },
];

const successLawId = 'form-validation.concrete-valid-container-cases-return-undefined';

oracleProperty<ValidationCase, ValidationObservation>({
  id: successLawId,
  law: {
    statement:
      'For each listed schema-valid container case, validation returns undefined without throwing.',
    authority:
      'Concrete success-path cases requested by the user in this conversation, 2026-12-17; omitted optional array and object fields preserve the listed current behavior.',
    limits:
      'This law covers only the four named array/object examples below. It does not make a general claim about every schema-valid value or about null.',
  },
  histories: successfulCases,
  label: (history) => history.name,
  model: (): ValidationObservation => ({
    threw: false,
    errorReturned: false,
    errorMessage: undefined,
  }),
  driver: (history, observe) => {
    observe(resultCheckpoint, validationObservation(history.schemaMap, history.values));
  },
  check: (_history, observations, expected) =>
    compareValidation(
      successLawId,
      observations,
      expected,
      'a listed valid container case returned an error or threw',
    ),
  calibrations: [
    {
      name: 'valid optional array item returns undefined',
      law: successLawId,
      difference: 'a listed valid container case returned an error or threw',
      history: { enumerated: 0 },
      corrupt: (observations) =>
        observations.map((observation) =>
          observation.checkpoint === resultCheckpoint
            ? {
                ...observation,
                value: { threw: false, errorReturned: true, errorMessage: 'wrong value' },
              }
            : observation,
        ),
    },
  ],
  owns: ['src/core/formValidation.ts#isContainerTypeMismatch'],
});

const childRequiredLawId =
  'form-validation.omitted-optional-object-still-checks-required-child';

const requiredChildSchema: ValidationSchema = {
  kind: 'object',
  required: false,
  fields: { label: { kind: 'text', required: true } },
};

const requiredChildCases: ReadonlyArray<ValidationCase> = [
  {
    name: 'omitted optional object with required child',
    schemaMap: { details: requiredChildSchema },
    values: {},
  },
];

oracleProperty<ValidationCase, ValidationObservation>({
  id: childRequiredLawId,
  law: {
    statement:
      'For an omitted optional object with a required text child, validation returns the child-required error without throwing.',
    authority:
      'Current behavior explicitly identified by the user in this conversation, 2026-12-17: an omitted object still checks required child fields.',
    limits:
      'This law covers only an omitted optional object whose named text child is required.',
  },
  histories: requiredChildCases,
  label: (history) => history.name,
  model: (): ValidationObservation => ({
    threw: false,
    errorReturned: true,
    errorMessage: 'details.label is required',
  }),
  driver: (history, observe) => {
    observe(resultCheckpoint, validationObservation(history.schemaMap, history.values));
  },
  check: (_history, observations, expected) =>
    compareValidation(
      childRequiredLawId,
      observations,
      expected,
      'an omitted optional object stopped validating its required child',
      true,
    ),
  calibrations: [
    {
      name: 'omitted optional object skips its required child',
      law: childRequiredLawId,
      difference: 'stopped validating its required child',
      history: { enumerated: 0 },
      corrupt: (observations) =>
        observations.map((observation) =>
          observation.checkpoint === resultCheckpoint
            ? {
                ...observation,
                value: { threw: false, errorReturned: false, errorMessage: undefined },
              }
            : observation,
        ),
    },
  ],
  owns: ['src/core/formValidation.ts#isContainerTypeMismatch'],
});
