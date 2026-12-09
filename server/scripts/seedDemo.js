require('dotenv').config();

const dns = require('dns');
dns.setServers(['8.8.8.8', '8.8.4.4']);
const mongoose = require('mongoose');
const Title = require('../src/models/Title');
const TimelineEvent = require('../src/models/TimelineEvent');

const demoTitles = [
  {
    name: 'Signal Lost',
    description: 'An original short mystery created as sample data for the Watchspace demo.',
    genre: ['Mystery', 'Sci-Fi'], contentType: 'movie', releaseYear: 2025, isTrending: true,
    durationSeconds: 600, posterUrl: 'https://images.unsplash.com/photo-1462331940025-496dfbfc7564?auto=format&fit=crop&w=900&q=85',
  },
  {
    name: 'Kitsune Night',
    description: 'An original animated series about a courier who carries messages between worlds.',
    genre: ['Adventure', 'Fantasy'], contentType: 'anime', releaseYear: 2025, isTrending: true,
    durationSeconds: 1440, posterUrl: 'https://images.unsplash.com/photo-1519608487953-e999c86e7455?auto=format&fit=crop&w=900&q=85',
  },
  {
    name: 'Northbound',
    description: 'An original series following a small crew on the last train through the north.',
    genre: ['Drama', 'Adventure'], contentType: 'series', releaseYear: 2024, isTrending: true,
    durationSeconds: 2700, posterUrl: 'https://images.unsplash.com/photo-1470252649378-9c29740c9fa8?auto=format&fit=crop&w=900&q=85',
  },
  {
    name: 'The Last Orchard',
    description: 'An original film about two siblings returning to their family orchard.',
    genre: ['Drama', 'Mystery'], contentType: 'movie', releaseYear: 2024, isTrending: false,
    durationSeconds: 6600, posterUrl: 'https://images.unsplash.com/photo-1500382017468-9049fed747ef?auto=format&fit=crop&w=900&q=85',
  },
  {
    name: 'Saffron Skies',
    description: 'An original anime film about a young pilot mapping forgotten islands.',
    genre: ['Anime', 'Adventure'], contentType: 'anime', releaseYear: 2023, isTrending: false,
    durationSeconds: 5700, posterUrl: 'https://images.unsplash.com/photo-1534447677768-be436bb09401?auto=format&fit=crop&w=900&q=85',
  },
  {
    name: 'After Hours',
    description: 'An original comedy series about the staff of a neighborhood cinema.',
    genre: ['Comedy', 'Slice of Life'], contentType: 'series', releaseYear: 2023, isTrending: false,
    durationSeconds: 1800, posterUrl: 'https://images.unsplash.com/photo-1489599844904-2f5d44c1c689?auto=format&fit=crop&w=900&q=85',
  },
];

const timeline = [
  { tsSeconds: 12, type: 'trivia', text: 'The station clock stops at 9:17, a time that appears again later in the story.' },
  { tsSeconds: 48, type: 'character', text: 'Mira Chen is the night engineer responsible for the remote research station.' },
  { tsSeconds: 96, type: 'glossary', text: 'A beacon is a transmitter that sends a repeating location signal.' },
  { tsSeconds: 142, type: 'trivia', text: 'The distress signal contains three short pulses followed by one long pulse.' },
  { tsSeconds: 215, type: 'variationPoint', text: 'The crew can use either the backup radio or the emergency beacon.' , payload: { options: ['backup_radio', 'emergency_beacon'] } },
  { tsSeconds: 306, type: 'character', text: 'Jonas Vale is the station medic and Mira’s only crewmate on the night shift.' },
  { tsSeconds: 420, type: 'trivia', text: 'The signal source is moving, which means it is not coming from the fixed relay tower.' },
  { tsSeconds: 552, type: 'glossary', text: 'Telemetry is the automatic recording and transmission of equipment readings.' },
];

const additionalTimelines = {
  'Kitsune Night': [
    { tsSeconds: 12, type: 'character', text: 'Akari, a fox courier, carries lost letters between the human city and a hidden spirit district.' },
    { tsSeconds: 60, type: 'trivia', text: 'A blue lantern marks the only safe crossing between the two worlds.' },
  ],
  Northbound: [
    { tsSeconds: 12, type: 'character', text: 'Train conductor Dev follows a signal to a platform missing from the railway map.' },
    { tsSeconds: 90, type: 'trivia', text: 'The final northbound train stops when its lights reach the frozen pass.' },
  ],
  'The Last Orchard': [
    { tsSeconds: 12, type: 'character', text: 'Leela and Arun return to their family orchard after an old radio starts playing their father’s voice.' },
    { tsSeconds: 110, type: 'trivia', text: 'An empty row of apple trees hides the locked storm cellar.' },
  ],
  'Saffron Skies': [
    { tsSeconds: 12, type: 'character', text: 'Pilot Nila finds a map fragment pointing beyond the storm to a chain of uncharted islands.' },
    { tsSeconds: 85, type: 'trivia', text: 'The island lighthouse flashes once for each missing crew member.' },
  ],
  'After Hours': [
    { tsSeconds: 12, type: 'trivia', text: 'Cinema manager Ravi finds a ticket from a film that disappeared from the theater archive.' },
    { tsSeconds: 75, type: 'trivia', text: 'The night projectionist remembers hearing a second projector run by itself.' },
  ],
};

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required.');
  await mongoose.connect(process.env.MONGODB_URI);

  const titles = [];
  for (const demoTitle of demoTitles) {
    const title = await Title.findOneAndUpdate(
      { name: demoTitle.name, description: demoTitle.description },
      { $set: demoTitle },
      { returnDocument: 'after', upsert: true, runValidators: true },
    );
    titles.push(title);
  }

  const title = titles[0];
  await TimelineEvent.deleteMany({ titleId: title.id });
  const events = await TimelineEvent.insertMany(timeline.map((event) => ({ ...event, titleId: title.id, verified: false })));
  for (const demoTitle of titles.slice(1)) {
    const additionalEvents = additionalTimelines[demoTitle.name] || [];
    await TimelineEvent.deleteMany({ titleId: demoTitle.id });
    if (additionalEvents.length) {
      await TimelineEvent.insertMany(additionalEvents.map((event) => ({ ...event, titleId: demoTitle.id, verified: false })));
    }
  }
  const totalTimelineEvents = events.length + titles.slice(1).reduce((count, demoTitle) => count + (additionalTimelines[demoTitle.name] || []).length, 0);
  console.log('Seeded ' + titles.length + ' demo titles and ' + totalTimelineEvents + ' timeline events.');
  console.log(`Featured title ID: ${title.id}`);
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  });
