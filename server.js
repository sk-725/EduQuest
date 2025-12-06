const express = require('express');
const path = require('path');
const dotenv = require('dotenv');

dotenv.config();

const PORT = process.env.PORT || 4000;
const app = express();

app.use(express.static(__dirname));

app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', mode: 'mock' });
});

app.get(/^(?!\/api\/).*/, (_req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => {
    console.log(`EduQuest mock server running on port ${PORT}`);
});

