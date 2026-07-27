const arrayIsArray = Array.isArray;
const defineProperty = Object.defineProperty;
const getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
const deleteProperty = Reflect.deleteProperty;

export class InvalidArrayShape extends TypeError {
  constructor(reason: string) {
    super(`Invalid semantic array: ${reason}`);
    this.name = "InvalidArrayShape";
  }
}

export function isArray(value: unknown): value is readonly unknown[] {
  return arrayIsArray(value);
}

export function ownArrayLength(value: readonly unknown[]): number {
  if (!arrayIsArray(value)) {
    throw new InvalidArrayShape("expected array");
  }
  const descriptor = getOwnPropertyDescriptor(value, "length");
  if (
    !descriptor ||
    !("value" in descriptor) ||
    typeof descriptor.value !== "number" ||
    !Number.isSafeInteger(descriptor.value) ||
    descriptor.value < 0
  ) {
    throw new InvalidArrayShape("length is not an own non-negative integer");
  }
  return descriptor.value;
}

export function ownArrayValue<T>(
  value: readonly T[],
  index: number,
): T {
  const length = ownArrayLength(value);
  if (!Number.isSafeInteger(index) || index < 0 || index >= length) {
    throw new InvalidArrayShape(`index ${index} is outside length ${length}`);
  }
  const descriptor = getOwnPropertyDescriptor(value, String(index));
  if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) {
    throw new InvalidArrayShape(`index ${index} is not an own data property`);
  }
  return descriptor.value as T;
}

export function ownArrayForEach<T>(
  value: readonly T[],
  callback: (item: T, index: number) => void,
): void {
  const length = ownArrayLength(value);
  for (let index = 0; index < length; index += 1) {
    callback(ownArrayValue(value, index), index);
  }
}

export function ownArrayMap<T, U>(
  value: readonly T[],
  callback: (item: T, index: number) => U,
): U[] {
  const result: U[] = [];
  ownArrayForEach(value, (item, index) => {
    appendOwnArrayValue(result, callback(item, index));
  });
  return result;
}

export function ownArrayEvery<T>(
  value: readonly T[],
  predicate: (item: T, index: number) => boolean,
): boolean {
  const length = ownArrayLength(value);
  for (let index = 0; index < length; index += 1) {
    if (!predicate(ownArrayValue(value, index), index)) return false;
  }
  return true;
}

export function ownArraySome<T>(
  value: readonly T[],
  predicate: (item: T, index: number) => boolean,
): boolean {
  const length = ownArrayLength(value);
  for (let index = 0; index < length; index += 1) {
    if (predicate(ownArrayValue(value, index), index)) return true;
  }
  return false;
}

export function ownArrayFind<T>(
  value: readonly T[],
  predicate: (item: T, index: number) => boolean,
): T | undefined {
  const length = ownArrayLength(value);
  for (let index = 0; index < length; index += 1) {
    const item = ownArrayValue(value, index);
    if (predicate(item, index)) return item;
  }
  return undefined;
}

export function ownArrayIncludes<T>(
  value: readonly T[],
  expected: T,
): boolean {
  return ownArraySome(
    value,
    (item) => item === expected || (item !== item && expected !== expected),
  );
}

export function appendOwnArrayValue<T>(value: T[], item: T): void {
  const index = ownArrayLength(value);
  defineProperty(value, String(index), {
    value: item,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

export function appendOwnArrayValues<T>(
  target: T[],
  source: readonly T[],
): void {
  ownArrayForEach(source, (item) => appendOwnArrayValue(target, item));
}

export function removeFirstOwnArrayValue<T>(value: T[]): T | undefined {
  const length = ownArrayLength(value);
  if (length === 0) return undefined;
  const first = ownArrayValue(value, 0);
  for (let index = 1; index < length; index += 1) {
    defineProperty(value, String(index - 1), {
      value: ownArrayValue(value, index),
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  if (!deleteProperty(value, String(length - 1))) {
    throw new InvalidArrayShape("last element is not configurable");
  }
  defineProperty(value, "length", {
    value: length - 1,
    writable: true,
  });
  return first;
}

export function ownArrayLast<T>(value: readonly T[]): T | undefined {
  const length = ownArrayLength(value);
  return length === 0 ? undefined : ownArrayValue(value, length - 1);
}

export function ownArrayJoin(
  value: readonly string[],
  separator: string,
): string {
  let result = "";
  ownArrayForEach(value, (item, index) => {
    if (index > 0) result += separator;
    result += item;
  });
  return result;
}

export function sortOwnArray<T>(
  value: T[],
  compare: (left: T, right: T) => number,
): void {
  const length = ownArrayLength(value);
  for (let index = 1; index < length; index += 1) {
    const item = ownArrayValue(value, index);
    let cursor = index - 1;
    while (cursor >= 0 && compare(ownArrayValue(value, cursor), item) > 0) {
      defineProperty(value, String(cursor + 1), {
        value: ownArrayValue(value, cursor),
        enumerable: true,
        configurable: true,
        writable: true,
      });
      cursor -= 1;
    }
    defineProperty(value, String(cursor + 1), {
      value: item,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
}

export function concatOwnArrays<T>(
  ...sources: readonly (readonly T[])[]
): T[] {
  const result: T[] = [];
  ownArrayForEach(sources, (source) => appendOwnArrayValues(result, source));
  return result;
}

export function uniqueOwnArray<T>(value: readonly T[]): T[] {
  const result: T[] = [];
  ownArrayForEach(value, (item) => {
    if (!ownArrayIncludes(result, item)) appendOwnArrayValue(result, item);
  });
  return result;
}
