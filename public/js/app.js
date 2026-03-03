const VoiceAssistant = {
    synth: window.speechSynthesis,
    status: 'stopped', // 'stopped', 'playing', 'paused'
    utterancesToQueue: [],
    selectedVoice: null,

    init(containerId) {
        this.stop();

        // Preload voices
        if (this.synth.getVoices().length === 0) {
            this.synth.onvoiceschanged = () => {
                this.synth.getVoices();
            };
        }

        const container = document.getElementById(containerId);
        if (!container) return;

        const cards = Array.from(container.querySelectorAll('.result-card'));

        let emergencyCard = null;
        let otherCards = [];

        cards.forEach(card => {
            const titleEl = card.querySelector('h4');
            if (titleEl && titleEl.innerText.toLowerCase().includes('emergency warning signs')) {
                emergencyCard = card;
            } else {
                otherCards.push(card);
            }
        });

        // Ensure Emergency Warning Signs is at the end
        const sortedCards = emergencyCard ? [...otherCards, emergencyCard] : otherCards;

        this.utterancesToQueue = [];

        sortedCards.forEach(card => {
            const titleEl = card.querySelector('h4');
            if (titleEl) {
                const isEmergency = titleEl.innerText.toLowerCase().includes('emergency warning signs');

                this.utterancesToQueue.push({
                    text: titleEl.innerText,
                    rate: isEmergency ? 0.85 : 1,
                    pitch: isEmergency ? 1.1 : 1
                });

                // Get all paragraphs and list items in logical order
                const contentNodes = card.querySelectorAll('p, li');
                contentNodes.forEach(node => {
                    if (node.innerText.trim()) {
                        this.utterancesToQueue.push({
                            text: node.innerText.trim(),
                            rate: isEmergency ? 0.85 : 1,
                            pitch: isEmergency ? 1.0 : 1
                        });
                    }
                });
            } else {
                // For raw output where there are no h4s, just read paragraphs
                const pNodes = card.querySelectorAll('p');
                pNodes.forEach(p => {
                    if (p.innerText.trim()) {
                        this.utterancesToQueue.push({
                            text: p.innerText.trim(),
                            rate: 1, pitch: 1
                        });
                    }
                });
            }
        });
    },

    toggle() {
        const btn = document.getElementById('voice-assistant-btn');
        if (this.status === 'stopped') {
            if (this.utterancesToQueue && this.utterancesToQueue.length > 0) {
                this.status = 'playing';
                if (btn) btn.innerHTML = '<span style="margin-right:8px;">⏸</span> Pause Audio';

                if (!this.selectedVoice) {
                    const voices = this.synth.getVoices();
                    // Prioritize clear and natural English voices
                    this.selectedVoice = voices.find(v => v.name.includes('Google US English') || v.name.includes('Google UK English Female'))
                        || voices.find(v => v.name.toLowerCase().includes('natural') && v.lang.includes('en'))
                        || voices.find(v => v.name.includes('Microsoft Hazel') || v.name.includes('Microsoft Zira') || v.name.includes('Microsoft Mark'))
                        || voices.find(v => v.lang.startsWith('en'));
                }

                this.utterancesToQueue.forEach((item, index) => {
                    const u = new SpeechSynthesisUtterance(item.text);
                    if (this.selectedVoice) u.voice = this.selectedVoice;
                    // Lower rate slightly for clearer medical reading
                    u.rate = item.rate * 0.92;
                    u.pitch = item.pitch;

                    if (index === this.utterancesToQueue.length - 1) {
                        u.onend = () => this.resetState();
                    }
                    this.synth.speak(u);
                });
            }
        } else if (this.status === 'playing') {
            this.status = 'paused';
            this.synth.pause();
            if (btn) btn.innerHTML = '<span style="margin-right:8px;">▶</span> Resume Audio';
        } else if (this.status === 'paused') {
            this.status = 'playing';
            this.synth.resume();
            if (btn) btn.innerHTML = '<span style="margin-right:8px;">⏸</span> Pause Audio';
        }
    },

    stop() {
        this.synth.cancel();
        this.resetState();
    },

    resetState() {
        this.status = 'stopped';
        const btn = document.getElementById('voice-assistant-btn');
        if (btn) btn.innerHTML = '<span style="margin-right:8px;">🔊</span> Read Analysis';
    }
};

const app = {
    state: {
        patient: {},
        doctor: {},
        currentPart: '',
        currentCaseId: null,
        currentAnalysisRaw: null,
        pollInterval: null,
        doctorPollInterval: null,
        currentDoctorReqId: null
    },

    showView: (viewId) => {
        document.querySelectorAll('.view').forEach(v => {
            v.classList.remove('active');
            v.classList.add('hidden');
        });

        const targetView = document.getElementById(viewId);
        targetView.classList.remove('hidden');

        // Wait for next frame to apply active class for transition
        requestAnimationFrame(() => {
            targetView.classList.add('active');
        });

        // Initialize 3D contexts if necessary
        if (viewId === 'patient-anatomy') {
            initPatient3D();
        } else if (viewId === 'doctor-anatomy') {
            initDoctor3D();
        } else {
            // Clean up or pause render loops
            if (window.patientRenderer) window.patientControls.enabled = false;
            if (window.doctorRenderer) window.doctorControls.enabled = false;
        }

        // Stop Voice Assistant if navigating away
        VoiceAssistant.stop();
    },

    handlePatientLogin: (e) => {
        e.preventDefault();
        app.state.patient = {
            name: document.getElementById('patient-name').value,
            gender: document.getElementById('patient-gender').value,
            age: document.getElementById('patient-age').value,
            bp: document.getElementById('patient-bp').value,
            sugar: document.getElementById('patient-sugar').value,
            hr: document.getElementById('patient-hr').value
        };

        // Update UI
        document.getElementById('display-p-name').innerText = app.state.patient.name;
        document.getElementById('display-p-age').innerText = `${app.state.patient.age} yrs`;
        document.getElementById('display-p-gender').innerText = app.state.patient.gender;

        const hrBadge = document.getElementById('display-p-hr');
        if (app.state.patient.hr && app.state.patient.hr.trim() !== '') {
            hrBadge.innerText = `HR: ${app.state.patient.hr} bpm`;
            const hrVal = parseInt(app.state.patient.hr, 10);
            if (!isNaN(hrVal)) {
                if (hrVal < 60 || hrVal > 100) hrBadge.style.color = 'var(--warning)';
                else hrBadge.style.color = 'var(--success)';
            } else {
                hrBadge.style.removeProperty('color');
            }
        } else {
            hrBadge.innerText = `HR: --`;
            hrBadge.style.removeProperty('color');
        }

        const bpBadge = document.getElementById('display-p-bp');
        if (app.state.patient.bp && app.state.patient.bp.trim() !== '') {
            bpBadge.innerText = `BP: ${app.state.patient.bp}`;
            const bpParts = app.state.patient.bp.split('/');
            if (bpParts.length === 2) {
                const sys = parseInt(bpParts[0], 10);
                const dia = parseInt(bpParts[1], 10);
                if (!isNaN(sys) && !isNaN(dia)) {
                    if (sys < 90 || dia < 60) bpBadge.style.color = 'var(--warning)';
                    else if (sys > 120 || dia > 80) bpBadge.style.color = 'var(--danger)';
                    else bpBadge.style.color = 'var(--success)';
                } else {
                    bpBadge.style.removeProperty('color');
                }
            } else {
                bpBadge.style.removeProperty('color');
            }
        } else {
            bpBadge.innerText = `BP: --`;
            bpBadge.style.removeProperty('color');
        }

        const sugarBadge = document.getElementById('display-p-sugar');
        if (app.state.patient.sugar && app.state.patient.sugar.trim() !== '') {
            sugarBadge.innerText = `Sugar: ${app.state.patient.sugar}`;
            const sugarVal = parseInt(app.state.patient.sugar, 10);
            if (!isNaN(sugarVal)) {
                if (sugarVal < 70) sugarBadge.style.color = 'var(--warning)';
                else if (sugarVal > 140) sugarBadge.style.color = 'var(--danger)';
                else sugarBadge.style.color = 'var(--success)';
            } else {
                sugarBadge.style.removeProperty('color');
            }
        } else {
            sugarBadge.innerText = `Sugar: --`;
            sugarBadge.style.removeProperty('color');
        }

        app.showView('patient-anatomy');
        app.fetchHealthSuggestions();
    },

    handleDoctorLogin: (e) => {
        e.preventDefault();
        const email = document.getElementById('doctor-email').value;
        const pass = document.getElementById('doctor-password').value;

        if (email !== 'aidoctor@gmail.com' || pass !== '123456789') {
            document.getElementById('doctor-error').innerText = 'Access Denied: Invalid Credentials';
            return;
        }

        app.state.doctor = {
            name: document.getElementById('doctor-name').value,
            theme: document.getElementById('doctor-theme').value
        };

        document.getElementById('display-d-name').innerText = app.state.doctor.name;
        document.getElementById('display-d-theme').innerText = app.state.doctor.theme;

        if (app.state.doctor.theme === 'Nervous System') {
            document.getElementById('ns-left-panel').classList.remove('hidden');
        } else {
            document.getElementById('ns-left-panel').classList.add('hidden');
        }

        app.showView('doctor-anatomy');
    },

    openDoctorRequestModal: (req) => {
        app.state.currentDoctorReqId = req.id;
        document.getElementById('req-patient-name').innerText = req.patient.name;
        document.getElementById('req-case-id').innerText = req.id;
        document.getElementById('req-part-name').innerText = req.bodyPart;

        let jsonStr = req.analysisRaw;

        // Handle object vs string safely
        if (typeof req.analysisRaw === 'object') {
            jsonStr = JSON.stringify(req.analysisRaw, null, 2);
        } else if (typeof req.analysisRaw === 'string') {
            try {
                // Remove markdown fences if present
                let cleanStr = req.analysisRaw.replace(/```json/g, '').replace(/```/g, '').trim();
                const parsed = JSON.parse(cleanStr);
                jsonStr = JSON.stringify(parsed, null, 2);
            } catch (e) {
                // Fallback to match if possible
                try {
                    const match = req.analysisRaw.match(/\{[\s\S]*\}/);
                    if (match) {
                        const parsed = JSON.parse(match[0]);
                        jsonStr = JSON.stringify(parsed, null, 2);
                    }
                } catch (e2) { }
            }
        }

        document.getElementById('req-json-editor').value = jsonStr;
        document.getElementById('doctor-request-modal').classList.remove('hidden');
    },

    closeDoctorRequestModal: () => {
        document.getElementById('doctor-request-modal').classList.add('hidden');
        app.state.currentDoctorReqId = null;
    },

    approveDoctorRequest: async (status) => {
        if (!app.state.currentDoctorReqId) return;
        const modifiedAnalysis = document.getElementById('req-json-editor').value;
        try {
            // Verify it is still valid JSON if modified
            if (status === 'modified') JSON.parse(modifiedAnalysis);
        } catch (e) {
            alert("Invalid JSON format. Please fix editing errors before approving.");
            return;
        }

        try {
            await fetch('/api/doctor-approve', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: app.state.currentDoctorReqId,
                    status: status,
                    modifiedAnalysis: modifiedAnalysis
                })
            });
            app.closeDoctorRequestModal();
            app.fetchDoctorRequests();
        } catch (e) {
            alert('Failed to approve request.');
        }
    },

    fetchHealthSuggestions: async () => {
        const panel = document.getElementById('health-suggestions-panel');
        const list = document.getElementById('health-suggestions-list');
        const loading = document.getElementById('health-loading');

        panel.classList.remove('hidden');
        list.innerHTML = '';
        loading.classList.remove('hidden');

        try {
            const res = await fetch('/api/health-suggestions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(app.state.patient)
            });

            if (!res.ok) {
                throw new Error(`Server returned ${res.status}: Ensure you have restarted the Node.js server!`);
            }

            const data = await res.json();

            loading.classList.add('hidden');
            let suggestions = [];
            try {
                // Ensure robustness against LLM variations in formatting
                const jsonMatch = data.result.match(/\[[\s\S]*\]/);
                if (jsonMatch) {
                    suggestions = JSON.parse(jsonMatch[0]);
                } else {
                    throw new Error("No JSON format found in response");
                }
            } catch (e) {
                console.warn("Falling back to line-by-line parse due to invalid JSON format from AI.", e);
                suggestions = data.result.split('\n').filter(s => s.trim().length > 5);
            }

            // Render up to 5 items to UI
            suggestions.slice(0, 5).forEach((text, index) => {
                const li = document.createElement('li');
                // Strip numbers/bullets from beginning if AI included them incorrectly
                li.innerText = text.replace(/^[-\d.*]+\s*/, '').trim();
                li.style.animationDelay = `${index * 0.15}s`;
                list.appendChild(li);
            });

        } catch (err) {
            console.error('Failed to load health suggestions:', err);
            loading.classList.add('hidden');
            list.innerHTML = '<li style="color: var(--danger)">Unable to load insights at this time. Please try logging in again later.</li>';
        }
    },

    openPainModal: (partName) => {
        app.state.currentPart = partName;
        document.getElementById('pain-part-name').innerText = partName.toUpperCase();
        document.getElementById('pain-part-id').value = partName;
        document.getElementById('patient-results').classList.add('hidden');
        document.getElementById('patient-results').innerHTML = '';
        document.getElementById('pain-form').style.display = 'block';
        document.getElementById('pain-modal').classList.remove('hidden');
    },

    closePainModal: () => {
        VoiceAssistant.stop();
        document.getElementById('pain-modal').classList.add('hidden');
    },

    submitPatientAnalysis: async (e) => {
        e.preventDefault();
        VoiceAssistant.stop();

        const payload = {
            ...app.state.patient,
            bodyPart: app.state.currentPart,
            intensity: document.getElementById('pain-intensity').value,
            duration: document.getElementById('pain-duration').value,
            activity: document.getElementById('pain-activity').value,
            swelling: document.getElementById('pain-swelling').value,
            injury: document.getElementById('pain-injury').value,
            symptoms: document.getElementById('pain-symptoms').value
        };

        document.getElementById('pain-form').style.display = 'none';
        document.getElementById('patient-loading').classList.remove('hidden');

        try {
            const res = await fetch('/api/analyze-patient', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();

            document.getElementById('patient-loading').classList.add('hidden');

            // CRITICAL: Store the original analysis so we can diff it later if the doctor modifies it
            app.state.currentAnalysisRaw = data.result;
            console.log("Original analysis stored in state.");

            app.renderPatientResults(data.result);



        } catch (err) {
            console.error(err);
            document.getElementById('patient-loading').classList.add('hidden');
            document.getElementById('pain-form').style.display = 'block';
            alert('Analysis failed. Check console.');
        }
    },

    renderPatientResults: (resultString) => {
        // Simple regex parser for markdown JSON blocks, or fallback parsing
        let parsed = {};
        try {
            const jsonStr = resultString.match(/\{[\s\S]*\}/)[0];
            parsed = JSON.parse(jsonStr);
        } catch (e) {
            console.log("Failed to parse JSON directly, showing raw format");
            parsed = { raw: resultString };
        }

        const container = document.getElementById('patient-results');
        document.getElementById('patient-loading').classList.add('hidden'); // Guarantee loading is hidden
        container.classList.remove('hidden');
        container.innerHTML = '';

        if (parsed.raw) {
            container.innerHTML = `<div class="result-card"><p>${parsed.raw.replace(/\n/g, '<br>')}</p></div>`;
            return;
        }

        const createCard = (title, content, extraClass = '') => {
            if (!content || (Array.isArray(content) && content.length === 0)) return '';
            let inner = '';
            if (Array.isArray(content)) {
                inner = `<ul>${content.map(c => `<li>${c}</li>`).join('')}</ul>`;
            } else {
                inner = `<p>${content}</p>`;
            }
            return `<div class="result-card ${extraClass}"><h4>${title}</h4>${inner}</div>`;
        };

        const getVal = (obj, keys) => {
            for (let k of keys) {
                if (obj[k] !== undefined) return obj[k];
            }
            return null;
        };

        const riskClass = `risk-${parsed.riskLevel ? parsed.riskLevel.trim() : 'Low'}`;

        container.innerHTML += createCard('Types of Pain', getVal(parsed, ['typesOfPain', 'TypesOfPain', 'types_of_pain', 'Types of Pain']));
        container.innerHTML += createCard('Possible Diseases', getVal(parsed, ['possibleDiseases', 'PossibleDiseases', 'possible_diseases', 'Possible Diseases']));
        container.innerHTML += createCard('Causes of Problem', getVal(parsed, ['causesOfProblem', 'CausesOfProblem', 'causes_of_problem', 'Causes of Problem', 'causes', 'Causes']));
        container.innerHTML += createCard('Risk Level', getVal(parsed, ['riskLevel', 'RiskLevel', 'risk_level', 'Risk Level']), riskClass);
        // Add gender-specific or generic styling class if needed, but simple card covers it
        container.innerHTML += createCard('Home Remedies', getVal(parsed, ['homeRemedies', 'HomeRemedies', 'home_remedies', 'Home Remedies']));
        container.innerHTML += createCard('Food Deficiency Guidance', getVal(parsed, ['foodDeficiencyGuidance', 'FoodDeficiencyGuidance', 'food_deficiency_guidance', 'Food Deficiency Guidance', 'foodGuidance']));
        container.innerHTML += createCard('Medicines Guidance', getVal(parsed, ['medicinesGuidance', 'MedicinesGuidance', 'medicines_guidance', 'Medicines Guidance', 'medicineGuidance']));
        container.innerHTML += createCard('Doctor Consultation', getVal(parsed, ['doctorConsultation', 'DoctorConsultation', 'doctor_consultation', 'Doctor Consultation']));
        container.innerHTML += createCard('Prevention Tips', getVal(parsed, ['preventionTips', 'PreventionTips', 'prevention_tips', 'Prevention Tips']));
        container.innerHTML += createCard('Emergency Warning Signs', getVal(parsed, ['emergencyWarningSigns', 'EmergencyWarningSigns', 'emergency_warning_signs', 'Emergency Warning Signs']), 'border-red');

        // Save raw analysis and case id
        app.state.currentAnalysisRaw = resultString;
        app.state.currentCaseId = null; // reset for new analysis
        if (app.state.pollInterval) clearInterval(app.state.pollInterval);

        // Append close btn, voice assistant btn, and send to doctor btn
        container.innerHTML += `
            <div style="text-align: center; margin-top: 15px; margin-bottom: 15px;">
                <button id="send-doc-btn" class="cyber-btn" onclick="app.sendToDoctor()" style="background: rgba(255, 165, 0, 0.2); border-color: orange; width: 100%;">
                    SEND TO DOCTOR VERIFICATION
                </button>
            </div>
            <div class="modal-actions" style="justify-content:center; gap: 10px; margin-top: 20px;">
                <button id="voice-assistant-btn" class="cyber-btn" onclick="VoiceAssistant.toggle()" style="background: rgba(0, 150, 255, 0.2); border-color: #0096ff;">
                    <span style="margin-right:8px;">🔊</span> Read Analysis
                </button>
                <button class="cyber-btn" onclick="app.closePainModal()">Close Analysis</button>
            </div>
        `;

        VoiceAssistant.init('patient-results');
    },

    sendToDoctor: async () => {
        const btn = document.getElementById('send-doc-btn');
        if (btn) {
            btn.innerText = 'Pending...';
            btn.disabled = true;
            btn.style.opacity = '0.7';
            // Instantly change color to indicate pending state
            btn.style.background = 'rgba(255, 255, 0, 0.2)';
            btn.style.borderColor = 'yellow';
            btn.style.color = 'yellow';
        }
        try {
            // Attempt to parse AI data simply to save to DB
            let parsed = {};
            try {
                const jsonStr = app.state.currentAnalysisRaw.match(/\{[\s\S]*\}/)[0];
                parsed = JSON.parse(jsonStr);
            } catch (e) {
                console.log("Failed to parse JSON for saving to DB");
            }

            // Basic mapping for streams
            let stream = 'General';
            const part = (app.state.currentPart || '').toLowerCase();
            if (part.includes('knee') || part.includes('shoulder') || part.includes('bone') || part.includes('ankle') || part.includes('wrist') || part.includes('spine')) {
                stream = 'Orthopedic';
            } else if (part.includes('brain') || part.includes('head') || part.includes('nerve')) {
                stream = 'Neurology';
            } else if (part.includes('heart') || part.includes('vein')) {
                stream = 'Cardiology';
            }

            const intensity = document.getElementById('pain-intensity')?.value || 'Normal';
            let severityNum = 2;
            if (intensity === 'Normal') severityNum = 5;
            if (intensity === 'High') severityNum = 8;

            const duration = document.getElementById('pain-duration')?.value || '0';
            const activity = document.getElementById('pain-activity')?.value || 'None';
            const swelling = document.getElementById('pain-swelling')?.value || 'None';
            const injury = document.getElementById('pain-injury')?.value || 'None';
            const symptoms = document.getElementById('pain-symptoms')?.value || 'None';

            const res = await fetch('/api/create-case', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    meshName: app.state.currentPart,
                    anatomicalRegion: app.state.currentPart,
                    painLevel: severityNum,
                    painType: 'Patient Analysis Report',
                    duration: duration + ' days',
                    notes: `Patient: ${app.state.patient?.name}. Activity: ${activity}. Swelling: ${swelling}. Prev Injury: ${injury}. Other: ${symptoms}`,
                    aiAnalysis: parsed,
                    riskLevel: parsed.riskLevel || 'Low',
                    suggestedStream: stream
                })
            });

            const data = await res.json();
            if (data && data.data && (data.data._id || data.data.id)) {
                app.state.currentCaseId = data.data._id || data.data.id;
            } else {
                console.warn('create-case response missing data._id:', data);
                app.state.currentCaseId = null;
            }

            if (app.state.currentCaseId) {
                app.state.pollInterval = setInterval(app.pollDoctorStatus, 3000);
            }
        } catch (e) {
            console.error(e);
            if (btn) {
                btn.innerText = 'SEND TO DOCTOR VERIFICATION';
                btn.disabled = false;
                btn.style.opacity = '1';
                btn.style.background = 'rgba(255, 165, 0, 0.2)';
                btn.style.borderColor = 'orange';
                btn.style.color = '';
            }
        }
    },

    pollDoctorStatus: async () => {
        if (!app.state.currentCaseId) return;
        try {
            const res = await fetch('/api/patient-status/' + app.state.currentCaseId);
            const data = await res.json();

            if (data.status === 'agreed' || data.status === 'modified') {
                console.log(`Doctor ${data.status} with analysis`);
                clearInterval(app.state.pollInterval);

                // Render the results/diff with whatever data the doctor provided
                app.renderPatientResultsDiff(app.state.currentAnalysisRaw, data.modifiedAnalysis || app.state.currentAnalysisRaw);

                const btn = document.getElementById('send-doc-btn');
                if (btn) {
                    btn.innerText = 'Doctor Verified ✅';
                    btn.style.background = 'rgba(0, 255, 0, 0.4)';
                    btn.style.borderColor = '#00ff00';
                    btn.style.color = '#ffffff';
                }
            } else if (data.status === 'rejected') {
                clearInterval(app.state.pollInterval);
                const btn = document.getElementById('send-doc-btn');
                if (btn) {
                    btn.innerText = 'Analysis Rejected ❌';
                    btn.style.background = 'rgba(255, 0, 0, 0.3)';
                    btn.style.borderColor = 'red';
                }
                alert("The doctor has rejected this analysis request.");
            }
        } catch (e) {
            console.error("Polling error:", e);
        }
    },

    renderPatientResultsDiff: (originalStr, modifiedStr) => {
        console.log("Rendering result diff...");
        let origObj = {}, modObj = {};

        // Parse original (usually a string from Gemini)
        try {
            if (typeof originalStr === 'object' && originalStr !== null) {
                origObj = originalStr;
            } else if (typeof originalStr === 'string') {
                let cleanStr = originalStr.replace(/```json/g, '').replace(/```/g, '').trim();
                const match = cleanStr.match(/\{[\s\S]*\}/);
                origObj = JSON.parse(match ? match[0] : cleanStr);
            }
        } catch (e) {
            console.warn("Could not parse original analysis for diff", e);
            origObj = { raw: originalStr };
        }

        // Parse modified (usually an object from MongoDB)
        try {
            if (typeof modifiedStr === 'object' && modifiedStr !== null) {
                modObj = modifiedStr;
            } else if (typeof modifiedStr === 'string') {
                let cleanStr = modifiedStr.replace(/```json/g, '').replace(/```/g, '').trim();
                const match = cleanStr.match(/\{[\s\S]*\}/);
                modObj = JSON.parse(match ? match[0] : cleanStr);
            }
        } catch (e) {
            console.warn("Could not parse modified analysis for diff", e);
            modObj = { raw: modifiedStr };
        }

        const container = document.getElementById('patient-results');
        if (!container) return;

        container.classList.remove('hidden');
        container.innerHTML = '<h3 style="text-align:center; color: var(--success); text-shadow: 0 0 10px var(--success); margin-bottom:15px; font-family:Orbitron;">DOCTOR VERIFIED INSIGHTS</h3>';

        if (modObj.doctorNotes) {
            container.innerHTML += `
                <div class="result-card" style="border-left: 4px solid var(--neon-blue); background: rgba(0, 243, 255, 0.05);">
                    <h4 style="color: var(--neon-blue)">Doctor's Clinical Note</h4>
                    <p style="font-style: italic;">"${modObj.doctorNotes}"</p>
                </div>
            `;
        }

        const getDiffHTML = (oldText, newText) => {
            if (!oldText) oldText = '';
            if (!newText) newText = '';
            if (typeof oldText !== 'string') oldText = JSON.stringify(oldText);
            if (typeof newText !== 'string') newText = JSON.stringify(newText);

            if (!window.Diff) return newText; // Fallback if jsdiff not loaded

            const diff = window.Diff.diffWords(oldText, newText);
            let html = '';
            diff.forEach(part => {
                if (part.added) {
                    html += `<ins style="color: #00ff00; text-decoration: none; font-weight: bold; text-shadow: 0 0 5px #00ff00;">${part.value}</ins>`;
                } else if (part.removed) {
                    html += `<del style="color: #ff3333; opacity: 0.7;">${part.value}</del>`;
                } else {
                    html += part.value;
                }
            });
            return html;
        };

        const getVal = (obj, keys) => {
            for (let k of keys) {
                if (obj[k] !== undefined) return obj[k];
            }
            return null;
        };

        const createDiffCard = (title, keys, extraClass = '') => {
            let oldVal = getVal(origObj, keys);
            let newVal = getVal(modObj, keys);

            if (!oldVal && !newVal) return '';

            if (Array.isArray(oldVal)) oldVal = oldVal.join(', ');
            if (Array.isArray(newVal)) newVal = newVal.join(', ');

            const htmlContent = getDiffHTML(oldVal || '', newVal || '');
            return `<div class="result-card ${extraClass}"><h4>${title}</h4><p>${htmlContent}</p></div>`;
        };

        const processedKeys = new Set();
        const mainKeys = [
            { title: 'Types of Pain', keys: ['typesOfPain', 'TypesOfPain', 'types_of_pain', 'Types of Pain'] },
            { title: 'Possible Diseases', keys: ['possibleDiseases', 'PossibleDiseases', 'possible_diseases', 'Possible Diseases'] },
            { title: 'Causes of Problem', keys: ['causesOfProblem', 'CausesOfProblem', 'causes_of_problem', 'Causes of Problem', 'causes', 'Causes'] },
            { title: 'Risk Level', keys: ['riskLevel', 'RiskLevel', 'risk_level', 'Risk Level'], special: 'risk' },
            { title: 'Home Remedies', keys: ['homeRemedies', 'HomeRemedies', 'home_remedies', 'Home Remedies'] },
            { title: 'Food Deficiency Guidance', keys: ['foodDeficiencyGuidance', 'FoodDeficiencyGuidance', 'food_deficiency_guidance', 'Food Deficiency Guidance', 'foodGuidance'] },
            { title: 'Medicines Guidance', keys: ['medicinesGuidance', 'MedicinesGuidance', 'medicines_guidance', 'Medicines Guidance', 'medicineGuidance'] },
            { title: 'Doctor Consultation', keys: ['doctorConsultation', 'DoctorConsultation', 'doctor_consultation', 'Doctor Consultation'] },
            { title: 'Prevention Tips', keys: ['preventionTips', 'PreventionTips', 'prevention_tips', 'Prevention Tips'] },
            { title: 'Emergency Warning Signs', keys: ['emergencyWarningSigns', 'EmergencyWarningSigns', 'emergency_warning_signs', 'Emergency Warning Signs'], special: 'emergency' }
        ];

        if (origObj.raw && modObj.raw) {
            container.innerHTML += `<div class="result-card"><p>${getDiffHTML(origObj.raw, modObj.raw).replace(/\n/g, '<br>')}</p></div>`;
        } else {
            // Render main keys first
            mainKeys.forEach(m => {
                const card = createDiffCard(m.title, m.keys, m.special === 'risk' ? `risk-${(getVal(modObj, m.keys) || 'Low').trim()}` : (m.special === 'emergency' ? 'border-red' : ''));
                if (card) {
                    container.innerHTML += card;
                    m.keys.forEach(k => processedKeys.add(k));
                }
            });

            // Catch any extra keys the doctor might have added or that we missed
            Object.keys(modObj).forEach(k => {
                if (!processedKeys.has(k) && k !== 'doctorNotes' && k !== 'raw') {
                    let newVal = modObj[k];
                    let oldVal = getVal(origObj, [k]);

                    if (Array.isArray(newVal)) newVal = newVal.join(', ');
                    if (Array.isArray(oldVal)) oldVal = oldVal.join(', ');

                    container.innerHTML += `<div class="result-card"><h4>${k.charAt(0).toUpperCase() + k.slice(1)}</h4><p>${getDiffHTML(oldVal || '', newVal || '')}</p></div>`;
                }
            });
        }

        container.innerHTML += `
            <div style="text-align: center; margin-top: 15px; margin-bottom: 15px;">
                <button id="send-doc-btn" class="cyber-btn" disabled style="background: rgba(0, 255, 0, 0.2); border-color: green; width: 100%; opacity: 1;">
                    Doctor Agreed & Modified ✅
                </button>
            </div>
            <div class="modal-actions" style="justify-content:center; gap: 10px; margin-top: 20px;">
                <button id="voice-assistant-btn" class="cyber-btn" onclick="VoiceAssistant.toggle()" style="background: rgba(0, 150, 255, 0.2); border-color: #0096ff;">
                    <span style="margin-right:8px;">🔊</span> Read Analysis
                </button>
                <button class="cyber-btn" onclick="app.closePainModal()">Close Analysis</button>
            </div>
        `;

        VoiceAssistant.init('patient-results');
    },

    openDoctorModal: (partName) => {
        app.state.currentPart = partName;
        document.getElementById('doc-part-name').innerText = partName.toUpperCase();
        document.getElementById('doc-part-id').value = partName;
        document.getElementById('doctor-results').classList.add('hidden');
        document.getElementById('doctor-results').innerHTML = '';
        document.getElementById('doc-form').style.display = 'block';
        document.getElementById('doctor-modal').classList.remove('hidden');
    },

    closeDoctorModal: () => {
        VoiceAssistant.stop();
        document.getElementById('doctor-modal').classList.add('hidden');

        // Reset the Neural Signal Monitor
        const neuralNodes = document.querySelectorAll('.neural-node');
        if (neuralNodes.length > 0) {
            neuralNodes.forEach(node => node.classList.remove('active'));
            const impulses = document.querySelectorAll('.neural-impulse');
            impulses.forEach(imp => imp.style.animationDuration = '2s');

            const nsSpeed = document.getElementById('ns-speed');
            if (nsSpeed) nsSpeed.innerText = '110 m/s';

            const nsStatus = document.getElementById('ns-status');
            if (nsStatus) {
                nsStatus.innerText = 'ACTIVE';
                nsStatus.style.color = 'var(--success)';
            }

            const nsResponse = document.getElementById('ns-response');
            if (nsResponse) nsResponse.innerText = '0.12 s';
        }
    },

    submitDoctorAnalysis: async (e) => {
        e.preventDefault();
        VoiceAssistant.stop();

        const payload = {
            theme: app.state.doctor.theme,
            partName: app.state.currentPart,
            description: document.getElementById('doc-description').value
        };

        document.getElementById('doc-form').style.display = 'none';
        document.getElementById('doctor-loading').classList.remove('hidden');

        try {
            const res = await fetch('http://localhost:3000/api/analyze-doctor', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();

            document.getElementById('doctor-loading').classList.add('hidden');
            app.renderDoctorResults(data.result);
        } catch (err) {
            console.error(err);
            document.getElementById('doctor-loading').classList.add('hidden');
            document.getElementById('doc-form').style.display = 'block';
            alert('Analysis failed. Check console.');
        }
    },

    renderDoctorResults: (resultString) => {
        let parsed = {};
        try {
            // Remove markdown code block wrapping if present
            let cleanString = resultString.trim();
            if (cleanString.startsWith('```json')) {
                cleanString = cleanString.substring(7);
            } else if (cleanString.startsWith('```')) {
                cleanString = cleanString.substring(3);
            }
            if (cleanString.endsWith('```')) {
                cleanString = cleanString.substring(0, cleanString.length - 3);
            }

            // Try direct parse first
            try {
                parsed = JSON.parse(cleanString);
            } catch (e1) {
                // Regex fallback for loose JSON block
                const jsonMatch = cleanString.match(/\{[\s\S]*\}/);
                if (jsonMatch) {
                    parsed = JSON.parse(jsonMatch[0]);
                } else {
                    throw e1;
                }
            }
        } catch (e) {
            console.log("Failed to parse JSON directly, showing raw format", e);
            parsed = { raw: resultString };
        }

        const container = document.getElementById('doctor-results');
        container.classList.remove('hidden');
        container.innerHTML = '';

        if (parsed.raw) {
            container.innerHTML = `<div class="result-card"><p>${parsed.raw.replace(/\n/g, '<br>')}</p></div>`;
            return;
        }

        const createCard = (title, content) => {
            if (!content) return ''; // Skip empty cards
            let inner = '';
            if (Array.isArray(content)) {
                inner = `<ul>${content.map(c => `<li>${c}</li>`).join('')}</ul>`;
            } else {
                inner = `<p>${content}</p>`;
            }
            return `<div class="result-card"><h4>${title}</h4>${inner}</div>`;
        };

        container.innerHTML += createCard('Anatomy Description', parsed.anatomyDescription);
        container.innerHTML += createCard('Function', parsed.function);
        container.innerHTML += createCard('Common Disorders', parsed.commonDisorders);
        container.innerHTML += createCard('Symptoms', parsed.symptoms);
        container.innerHTML += createCard('Clinical Relevance', parsed.clinicalRelevance);
        container.innerHTML += createCard('Diagnostic Methods', parsed.diagnosticMethods);

        // Append close btn and voice assistant btn
        container.innerHTML += `
            <div class="modal-actions" style="justify-content:center; gap: 10px; margin-top: 20px;">
                <button id="voice-assistant-btn" class="cyber-btn" onclick="VoiceAssistant.toggle()" style="background: rgba(0, 150, 255, 0.2); border-color: #0096ff;">
                    <span style="margin-right:8px;">🔊</span> Read Analysis
                </button>
                <button class="cyber-btn" onclick="app.closeDoctorModal()">Close Analysis</button>
            </div>
        `;

        // Initialize voice assistant with the new content
        VoiceAssistant.init('doctor-results');
    }
};

window.onload = () => {
    // Show role selection by default
    app.showView('role-selection');
};
