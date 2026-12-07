const path = require('path');
const { loadImage } = require('@napi-rs/canvas');

const LOGO_PATH = path.join(__dirname, '..', 'assets', 'images', 'black and white jesusbot logo.png');
let logoPromise;

function drawRoundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

async function drawPoweredBy(ctx, width, height) {
  if (!logoPromise) logoPromise = loadImage(LOGO_PATH);
  const logo = await logoPromise;
  const scale = width / 3500;
  const pillWidth = 860 * scale;
  const pillHeight = 112 * scale;
  const pillX = (width - pillWidth) / 2;
  const pillY = height - 220 * scale;
  const logoSize = 70 * scale;
  const gap = 26 * scale;
  const fontSize = 30 * scale;
  const letterSpacing = 2.4 * scale;
  const label = 'POWERED BY JESUSBOT';

  ctx.save();
  ctx.shadowColor = 'rgba(17, 24, 39, 0.13)';
  ctx.shadowBlur = 20 * scale;
  ctx.shadowOffsetY = 7 * scale;
  drawRoundedRect(ctx, pillX, pillY, pillWidth, pillHeight, pillHeight / 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();

  ctx.font = `${fontSize}px "Inter Bold"`;
  const textWidth = [...label].reduce(
    (total, character) => total + ctx.measureText(character).width,
    0
  ) + (label.length - 1) * letterSpacing;
  const groupWidth = logoSize + gap + textWidth;
  const groupX = (width - groupWidth) / 2;
  ctx.drawImage(logo, groupX, pillY + (pillHeight - logoSize) / 2, logoSize, logoSize);

  ctx.fillStyle = '#374151';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  let textX = groupX + logoSize + gap;
  const textY = pillY + pillHeight / 2;
  for (const character of label) {
    ctx.fillText(character, textX, textY);
    textX += ctx.measureText(character).width + letterSpacing;
  }
}

module.exports = { drawPoweredBy };
