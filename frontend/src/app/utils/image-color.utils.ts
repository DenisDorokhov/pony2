export function dominantImageColor(image: HTMLImageElement): number[] | undefined {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 24;
    const context = canvas.getContext('2d');
    if (!context) {
      return undefined;
    }
    context.drawImage(image, 0, 0, 24, 24);
    const pixels = context.getImageData(0, 0, 24, 24).data;
    const buckets = new Map<string, {count: number; channels: number[]}>();
    for (let index = 0; index < pixels.length; index += 4) {
      const rgb = [pixels[index], pixels[index + 1], pixels[index + 2]];
      const brightness = (rgb[0] + rgb[1] + rgb[2]) / 3;
      if (brightness < 28 || brightness > 235) {
        continue;
      }
      const key = rgb.map(channel => Math.floor(channel / 32)).join(',');
      const bucket = buckets.get(key) ?? {count: 0, channels: [0, 0, 0]};
      bucket.count++;
      rgb.forEach((channel, index) => bucket.channels[index] += channel);
      buckets.set(key, bucket);
    }
    const bucket = [...buckets.values()].sort((a, b) => b.count - a.count)[0];
    return bucket?.channels.map(channel => channel / bucket.count);
  } catch {
    return undefined;
  }
}
