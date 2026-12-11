export function supportPalette(accent: string) {
  if (!/^#[a-f\d]{6}$/i.test(accent)) throw new Error('Expected the site green token in #RRGGBB format');
  const channels = accent.slice(1).match(/../g)!.map(value => parseInt(value, 16));
  const luminance = (rgb: number[]) => rgb.map(value => {
    const channel = value / 255;
    return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
  }).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
  const limit = 1.05 / 4.5 - .05;
  let ink = channels;
  while (luminance(ink) > limit) ink = ink.map(value => Math.floor(value * .8));
  return { accent, text: luminance(channels) > limit ? '#000000' : '#ffffff',
    ink: '#' + ink.map(value => value.toString(16).padStart(2, '0')).join('') };
}
