export type UUID = string;

const digits = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
let counter = 0n;

/** 给当前应用中的对象分配唯一标识。 */
export function GenerateUUID(prefix: string): UUID {
    let value = ++counter;
    let suffix = '';
    do {
        suffix = digits[Number(value % 62n)] + suffix;
        value /= 62n;
    } while (value > 0n);
    return `${prefix}:${suffix.padStart(5, '0')}`;
}
