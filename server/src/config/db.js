const mongoose = require('mongoose');

async function connectDatabase() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.warn('MONGODB_URI is not set; starting without a database connection.');
    return false;
  }

  await mongoose.connect(uri);
  console.log('Connected to MongoDB.');
  return true;
}

module.exports = { connectDatabase };
