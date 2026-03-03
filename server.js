const express = require('express');
const cors = require('cors');
const path = require('path');
const dotenv = require('dotenv');
const fetch = require('node-fetch');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());

// Serve static frontend files
app.use(express.static(path.join(__dirname, 'public')));

// Serve 3D models from the specific Windows path requested
// We mount this desktop directory as /models so the browser can easily load them.
const modelsPath = 'C:\\Users\\LENOVO\\OneDrive\\Desktop\\systems';
app.use('/models', express.static(modelsPath));

// Default route to serve index.html
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const fs = require('fs');
app.post('/api/debug', (req, res) => {
    fs.writeFileSync('debug-log.json', JSON.stringify(req.body, null, 2));
    res.sendStatus(200);
});

// Doctor Verification In-Memory DB
let pendingRequests = [];
let requestCounter = 1;

app.post('/api/send-to-doctor', (req, res) => {
    const caseData = req.body;
    caseData.id = requestCounter++;
    caseData.status = 'pending';
    pendingRequests.push(caseData);
    res.json({ success: true, id: caseData.id });
});

app.get('/api/doctor-requests', (req, res) => {
    res.json(pendingRequests);
});

app.post('/api/doctor-approve', (req, res) => {
    const { id, modifiedAnalysis, status } = req.body;
    const reqIndex = pendingRequests.findIndex(r => r.id === parseInt(id));
    if (reqIndex !== -1) {
        pendingRequests[reqIndex].status = status;
        if (modifiedAnalysis) {
            pendingRequests[reqIndex].modifiedAnalysis = modifiedAnalysis;
        }
        res.json({ success: true });
    } else {
        res.status(404).json({ error: 'Request not found' });
    }
});

app.get('/api/patient-status/:caseId', (req, res) => {
    const r = pendingRequests.find(r => r.id === parseInt(req.params.caseId));
    if (r) res.json(r);
    else res.status(404).json({ error: 'not found' });
});


// Perplexity AI Endpoint: Patient Analysis
app.post('/api/analyze-patient', async (req, res) => {
    try {
        const { age, gender, bp, sugar, bodyPart, intensity, duration, activity, swelling, symptoms, injury } = req.body;

        const prompt = `Medical assessment for localized pain.
Patient Details:
- Age: ${age}
- Gender: ${gender}
- Blood Pressure: ${bp || 'Not provided'}
- Sugar Level: ${sugar || 'Not provided'}

Pain Details:
- Location: ${bodyPart}
- Intensity: ${intensity}
- Duration: ${duration} days
- Trigger Activity: ${activity}
- Swelling: ${swelling}
- Other Symptoms: ${symptoms || 'None'}
- Previous Injury: ${injury}

Please provide a structured response, preferably as valid JSON with the following exactly named keys:
{
  "typesOfPain": ["type 1", "type 2"],
  "possibleDiseases": ["disease 1", "disease 2"],
  "causesOfProblem": ["cause 1", "cause 2"],
  "riskLevel": "Low / Moderate / High",
  "homeRemedies": ["remedy 1", "remedy 2"],
  "foodDeficiencyGuidance": ["guidance 1", "guidance 2"],
  "medicinesGuidance": ["medicine 1", "medicine 2"],
  "doctorConsultation": "explanation about when to consult",
  "preventionTips": ["tip 1", "tip 2"],
  "emergencyWarningSigns": ["sign 1", "sign 2"]
}`;

        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent?key=${process.env.GEMINI_API_KEY}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                systemInstruction: {
                    parts: [{ text: 'You are an advanced AI medical assistant providing localized pain assessment.' }]
                },
                contents: [{
                    parts: [{ text: prompt }]
                }],
                generationConfig: {
                    responseMimeType: "application/json"
                }
            })
        });

        if (!response.ok) {
            const errText = await response.text();
            throw new Error(`Gemini API Error: ${response.status} - ${errText}`);
        }

        const data = await response.json();
        const resultText = data.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
        res.json({ result: resultText });
    } catch (error) {
        console.error('Error in analyze-patient:', error);
        res.status(500).json({ error: 'Failed to analyze patient data.' });
    }
});

// Perplexity AI Endpoint: Doctor Analysis
app.post('/api/analyze-doctor', async (req, res) => {
    try {
        const { theme, partName, description } = req.body;

        const prompt = `Medical explanation for anatomy structure.
System: ${theme}
Structure: ${partName}
Doctor Question/Description: ${description}

Please provide a structured response, preferably as valid JSON with the following keys:
{
  "anatomyDescription": "Detailed anatomy description",
  "function": "Function of the structure",
  "commonDisorders": ["disorder 1", "disorder 2"],
  "symptoms": ["symptom 1", "symptom 2"],
  "clinicalRelevance": "Clinical relevance explanation",
  "diagnosticMethods": ["method 1", "method 2"]
}`;
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent?key=${process.env.GEMINI_API_KEY}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                systemInstruction: {
                    parts: [{ text: 'You are an advanced AI medical assistant providing anatomical analysis to doctors.' }]
                },
                contents: [{
                    parts: [{ text: prompt }]
                }],
                generationConfig: {
                    responseMimeType: "application/json"
                }
            })
        });

        if (!response.ok) {
            const errText = await response.text();
            console.error('Gemini API Error in analyze-doctor:', errText);
            throw new Error(`Gemini API Error: ${response.status} - ${errText}`);
        }

        const data = await response.json();
        console.log('Gemini Analysis Doctor Data:', JSON.stringify(data, null, 2));
        const resultText = data.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
        res.json({ result: resultText });
    } catch (error) {
        console.error('Error in analyze-doctor endpoint:', error);
        res.status(500).json({ error: 'Failed to analyze doctor data.', details: error.message });
    }
});

// Perplexity AI Endpoint: Health Suggestions
app.post('/api/health-suggestions', async (req, res) => {
    try {
        const { age, gender, bp, sugar, hr } = req.body;

        const prompt = `Analyze the patient's condition based on the following vitals:
- Age: ${age}, Gender: ${gender}
- Blood Pressure (BP): ${bp || 'Unknown'}
- Sugar Level: ${sugar || 'Unknown'}
- Heart Rate (HR): ${hr || 'Unknown'}

STRICT INSTRUCTION: You MUST return exactly 5 health suggestions/insights based specifically on these inputs (BP, Sugar, Heart Rate). Do not return more or fewer than 5 insights.
Provide the output strictly as a valid JSON array of exactly 5 strings:
["Point 1", "Point 2", "Point 3", "Point 4", "Point 5"]`;

        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent?key=${process.env.GEMINI_API_KEY}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                systemInstruction: {
                    parts: [{ text: 'You are a concise, helpful virtual health assistant.' }]
                },
                contents: [{
                    parts: [{ text: prompt }]
                }],
                generationConfig: {
                    responseMimeType: "application/json"
                }
            })
        });

        if (!response.ok) {
            const errText = await response.text();
            console.error('Gemini API Error Response:', errText);
            throw new Error(`Gemini API Error: ${response.status} - ${errText}`);
        }

        const data = await response.json();
        const resultText = data.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
        res.json({ result: resultText });
    } catch (error) {
        console.error('Error in health-suggestions:', error);
        res.status(500).json({ error: 'Failed to fetch suggestions.', details: error.message });
    }
});

app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});
