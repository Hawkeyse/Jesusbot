const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const projectRoot = path.join(__dirname, '..');
const commandDirectory = path.join(projectRoot, 'commands');
const catalogPath = path.join(projectRoot, 'assets', 'data', 'commandCatalog.json');

test('dashboard catalog includes every slash command exactly once', () => {
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const commandFiles = fs.readdirSync(commandDirectory)
    .filter(file => file.endsWith('.js'))
    .map(file => path.basename(file, '.js'))
    .sort();
  const catalogNames = catalog.commands.map(command => command.name).sort();

  assert.deepEqual(catalogNames, commandFiles);
  assert.equal(new Set(catalogNames).size, catalogNames.length);
});

test('every command belongs to a catalog category and Radio is marked coming soon', () => {
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const categoryIds = new Set(catalog.categories.map(category => category.id));

  for (const command of catalog.commands) {
    assert.ok(categoryIds.has(command.category), `${command.name} needs a category`);
    assert.ok(command.description, `${command.name} needs a description`);
  }

  assert.equal(
    catalog.commands.find(command => command.name === 'radio').status,
    'coming-soon'
  );
  assert.equal(
    catalog.commands.find(command => command.name === 'aimod').status,
    'coming-soon'
  );
});
