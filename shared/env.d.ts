// shared 自己做类型检查时用：网页（DOM）和中转（Workers）都自带 structuredClone
declare function structuredClone<T>(value: T): T
