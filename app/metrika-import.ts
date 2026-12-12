export const metrikaId = /^[1-9][0-9]{0,11}$/;
export function parseMetrikaSnippet(source: string): { id: string; webvisor?: boolean } {
  if (!source.trim()) throw new Error('Файл пуст. Загрузите стандартный код счётчика Яндекса.');
  if (source.length > 65536) throw new Error('Слишком большой файл. Максимум — 64 КБ.');
  const ids = new Set<string>(); const options = new Set<boolean>();
  const add = (id: string) => { if (!metrikaId.test(id)) throw new Error('Некорректный номер счётчика.'); ids.add(id); };
  const calls = [...source.matchAll(/\bym\s*\(\s*(['"]?)(\d+)\1\s*,\s*(['"])init\3\s*,\s*\{([^{}]*)\}\s*\)/g)];
  if ((source.match(/\bym\s*\([^)]*?['"]init['"]/g) ?? []).length !== calls.length) throw new Error('Повреждён вызов ym(..., init). Проверьте исходный TXT.');
  for (const call of calls) {
    add(call[2]);
    const body = call[4];
    const mentions = body.match(/(?:^|,)\s*['"]?webvisor['"]?\s*:/g) ?? [];
    const values = [...body.matchAll(/(?:^|,)\s*['"]?webvisor['"]?\s*:\s*(true|false)\s*(?=,|$)/g)];
    if (mentions.length !== values.length) throw new Error('Вебвизор должен быть указан как true или false.');
    values.forEach(value => options.add(value[1] === 'true'));
  }
  for (const match of source.matchAll(/https:\/\/mc\.yandex\.(?:ru|com)\/metrika\/tag\.js\?[^\s'"<>]*?\bid=(\d+)(?=[&#\s'"<>]|$)/g)) add(match[1]);
  for (const match of source.matchAll(/https:\/\/mc\.yandex\.(?:ru|com)\/watch\/(\d+)(?=[?\s'"<>/]|$)/g)) add(match[1]);
  if (!ids.size) throw new Error('Не найден номер счётчика в стандартном коде Яндекса.');
  if (ids.size !== 1) throw new Error('Найдены разные номера счётчиков. Настройки не изменены.');
  if (options.size > 1) throw new Error('Найдены противоречивые настройки Вебвизора.');
  return { id: [...ids][0], ...(options.size ? { webvisor: [...options][0] } : {}) };
}
