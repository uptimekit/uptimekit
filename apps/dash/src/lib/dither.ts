// The 4×4 Bayer matrix: the order in which a block's squares step up a tone.
export const bayer = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5],
];

export const clamp = (value: number) => Math.min(1, Math.max(0, value));

function hash(x: number, y: number) {
    const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return value - Math.floor(value);
}

export function noise(x: number, y: number) {
    const column = Math.floor(x);
    const row = Math.floor(y);
    const [u, v] = [x - column, y - row].map((t) => t * t * (3 - 2 * t));
    const top = hash(column, row) * (1 - u) + hash(column + 1, row) * u;
    const bottom =
        hash(column, row + 1) * (1 - u) + hash(column + 1, row + 1) * u;
    return top * (1 - v) + bottom * v - 0.5;
}
