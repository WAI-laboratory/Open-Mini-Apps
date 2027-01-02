/**
 * Deterministic procedural reference for Value & Grid Studio.
 * A warm sunset sky and sun, cool ridges and water, layered dark/mid/light
 * hills with a cream path, a red cabin and a dark tree silhouette.
 * No external assets and no random state.
 */

export function drawSample(ctx, width, height) {
  const w = width;
  const h = height;
  const x = (value) => value * w;
  const y = (value) => value * h;

  ctx.save();

  const ellipse = (cx, cy, rx, ry, fill) => {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  };

  // Warm sky.
  const sky = ctx.createLinearGradient(0, 0, 0, y(0.62));
  sky.addColorStop(0, '#e98a5c');
  sky.addColorStop(0.45, '#f2a367');
  sky.addColorStop(1, '#f8d3a2');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Sun and its glow.
  ellipse(x(0.72), y(0.25), y(0.19), y(0.19), 'rgba(255, 230, 160, 0.32)');
  ellipse(x(0.72), y(0.25), y(0.095), y(0.095), '#ffe9a8');
  ellipse(x(0.72), y(0.25), y(0.06), y(0.06), '#fff3c4');

  // Warm clouds.
  ellipse(x(0.18), y(0.15), x(0.16), y(0.024), 'rgba(252, 224, 196, 0.78)');
  ellipse(x(0.34), y(0.185), x(0.12), y(0.02), 'rgba(252, 224, 196, 0.65)');
  ellipse(x(0.08), y(0.28), x(0.1), y(0.016), 'rgba(250, 210, 178, 0.6)');

  // Far cool ridge.
  const farRidge = ctx.createLinearGradient(0, y(0.34), 0, y(0.64));
  farRidge.addColorStop(0, '#8c97bd');
  farRidge.addColorStop(1, '#6779a6');
  ctx.beginPath();
  ctx.moveTo(0, y(0.56));
  ctx.lineTo(x(0.13), y(0.41));
  ctx.lineTo(x(0.25), y(0.5));
  ctx.lineTo(x(0.39), y(0.36));
  ctx.lineTo(x(0.52), y(0.48));
  ctx.lineTo(x(0.68), y(0.4));
  ctx.lineTo(x(0.84), y(0.5));
  ctx.lineTo(w, y(0.44));
  ctx.lineTo(w, y(0.66));
  ctx.lineTo(0, y(0.66));
  ctx.closePath();
  ctx.fillStyle = farRidge;
  ctx.fill();

  // Near, darker cool ridge.
  ctx.beginPath();
  ctx.moveTo(0, y(0.6));
  ctx.lineTo(x(0.2), y(0.49));
  ctx.lineTo(x(0.34), y(0.56));
  ctx.lineTo(x(0.52), y(0.47));
  ctx.lineTo(x(0.7), y(0.57));
  ctx.lineTo(x(0.88), y(0.49));
  ctx.lineTo(w, y(0.55));
  ctx.lineTo(w, y(0.68));
  ctx.lineTo(0, y(0.68));
  ctx.closePath();
  ctx.fillStyle = '#4e628f';
  ctx.fill();

  // Cool lake.
  const water = ctx.createLinearGradient(0, y(0.55), 0, y(0.78));
  water.addColorStop(0, '#5a9cb5');
  water.addColorStop(1, '#2e6684');
  ctx.fillStyle = water;
  ctx.fillRect(0, y(0.55), w, y(0.24));

  // Sun path and ripples on the lake.
  ellipse(x(0.72), y(0.59), x(0.055), y(0.008), 'rgba(248, 205, 150, 0.75)');
  ellipse(x(0.72), y(0.625), x(0.04), y(0.007), 'rgba(248, 205, 150, 0.6)');
  ellipse(x(0.72), y(0.66), x(0.026), y(0.006), 'rgba(248, 205, 150, 0.48)');
  ellipse(x(0.2), y(0.61), x(0.07), y(0.005), 'rgba(155, 198, 214, 0.6)');
  ellipse(x(0.44), y(0.64), x(0.05), y(0.005), 'rgba(155, 198, 214, 0.5)');
  ellipse(x(0.38), y(0.7), x(0.085), y(0.006), 'rgba(155, 198, 214, 0.45)');

  // Mid-green left hill.
  ctx.beginPath();
  ctx.moveTo(0, y(0.5));
  ctx.quadraticCurveTo(x(0.18), y(0.52), x(0.3), y(0.62));
  ctx.quadraticCurveTo(x(0.4), y(0.68), x(0.46), y(0.8));
  ctx.lineTo(0, y(0.8));
  ctx.closePath();
  ctx.fillStyle = '#3a7a66';
  ctx.fill();

  // Darker green band along the hill base.
  ctx.beginPath();
  ctx.moveTo(0, y(0.62));
  ctx.quadraticCurveTo(x(0.22), y(0.68), x(0.42), y(0.82));
  ctx.lineTo(0, y(0.86));
  ctx.closePath();
  ctx.fillStyle = '#2a5c50';
  ctx.fill();

  // Warm red cabin on the far shore.
  ctx.fillStyle = '#c4553a';
  ctx.fillRect(x(0.78), y(0.46), x(0.12), y(0.17));
  ctx.fillStyle = '#8e3a2a';
  ctx.fillRect(x(0.86), y(0.46), x(0.04), y(0.17));
  ctx.beginPath();
  ctx.moveTo(x(0.75), y(0.48));
  ctx.lineTo(x(0.84), y(0.375));
  ctx.lineTo(x(0.93), y(0.48));
  ctx.closePath();
  ctx.fillStyle = '#3a2420';
  ctx.fill();
  ctx.fillStyle = '#40261f';
  ctx.fillRect(x(0.865), y(0.54), x(0.02), y(0.09));
  ctx.fillStyle = '#ffd98a';
  ctx.fillRect(x(0.8), y(0.51), x(0.032), y(0.05));

  // Right bank in front of the cabin base.
  ctx.beginPath();
  ctx.moveTo(x(0.66), y(0.8));
  ctx.quadraticCurveTo(x(0.8), y(0.62), w, y(0.52));
  ctx.lineTo(w, y(0.9));
  ctx.lineTo(x(0.6), y(0.9));
  ctx.closePath();
  ctx.fillStyle = '#35695a';
  ctx.fill();

  // Bushes on the banks.
  ellipse(x(0.7), y(0.78), x(0.07), y(0.035), '#2a5c50');
  ellipse(x(0.78), y(0.7), x(0.05), y(0.026), '#44806b');
  ellipse(x(0.32), y(0.68), x(0.06), y(0.028), '#2f6858');
  ellipse(x(0.42), y(0.76), x(0.07), y(0.03), '#44806b');

  // Mid-dark foreground hill.
  const fore = ctx.createLinearGradient(0, y(0.66), 0, h);
  fore.addColorStop(0, '#283244');
  fore.addColorStop(1, '#1a2230');
  ctx.beginPath();
  ctx.moveTo(0, y(0.68));
  ctx.quadraticCurveTo(x(0.2), y(0.64), x(0.38), y(0.74));
  ctx.quadraticCurveTo(x(0.56), y(0.84), x(0.74), y(0.83));
  ctx.quadraticCurveTo(x(0.9), y(0.82), w, y(0.78));
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fillStyle = fore;
  ctx.fill();

  // Darkest foreground band.
  ctx.beginPath();
  ctx.moveTo(0, y(0.86));
  ctx.quadraticCurveTo(x(0.28), y(0.82), x(0.5), y(0.9));
  ctx.quadraticCurveTo(x(0.72), y(0.96), w, y(0.88));
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fillStyle = '#141a24';
  ctx.fill();

  // Light cream path winding from the bottom edge to the water.
  ctx.beginPath();
  ctx.moveTo(x(0.34), h);
  ctx.bezierCurveTo(x(0.42), y(0.91), x(0.54), y(0.86), x(0.58), y(0.79));
  ctx.lineTo(x(0.65), y(0.79));
  ctx.bezierCurveTo(x(0.62), y(0.88), x(0.56), y(0.93), x(0.56), h);
  ctx.closePath();
  ctx.fillStyle = '#edc193';
  ctx.fill();

  // Dark tree silhouette on the left.
  ctx.fillStyle = '#12161d';
  ctx.beginPath();
  ctx.moveTo(x(0.11), y(0.88));
  ctx.quadraticCurveTo(x(0.125), y(0.62), x(0.135), y(0.4));
  ctx.lineTo(x(0.155), y(0.4));
  ctx.quadraticCurveTo(x(0.16), y(0.64), x(0.175), y(0.88));
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#161d27';
  ellipse(x(0.13), y(0.28), x(0.115), y(0.105), '#161d27');
  ellipse(x(0.06), y(0.35), x(0.07), y(0.065), '#161d27');
  ellipse(x(0.21), y(0.33), x(0.075), y(0.06), '#161d27');
  ellipse(x(0.12), y(0.2), x(0.07), y(0.06), '#1e2835');
  ellipse(x(0.19), y(0.25), x(0.05), y(0.045), '#1e2835');

  ctx.restore();
}
