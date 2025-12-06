// app.js - Unified frontend controller (signup/login/teacher, mood capture, quizzes, demo)
// Overwrite your existing app.js with this file.

/////////////////////// Configuration ///////////////////////
const FRAME_INTERVAL_MS = 1000;
const MOOD_API = '/api/mood_analyze';
const SIGNUP_API = '/api/signup';
const LOGIN_API = '/api/login';
const STUDENTS_API = '/api/students';
const STUDENT_RESULT_API = '/api/student_result';

/////////////////////// State ///////////////////////
const state = {
  currentPage: 'home',
  currentQuiz: null,
  quizStage: null,
  quizQuestions: [],
  quizAnswers: [],
  quizIndex: 0,
  moodData: [],
  attentionWarnings: 0,
  userProfile: null
};

/////////////////////// DOM Helpers ///////////////////////
const $ = id => document.getElementById(id);
const pages = {
  home: $('home-page'),
  signup: $('signup-page'),
  login: $('login-page'),
  teacherLogin: $('teacher-login-page'),
  dashboard: $('dashboard-page'),
  teacher: $('teacher-page'),
  quiz: $('quiz-page'),
  results: $('results-page'),
  demo: $('demo-page'),
  liveMeeting: $('live-meeting-page')
};

function showPage(key) {
  Object.values(pages).forEach(p => { if (p) p.classList.add('hidden'); });
  if (pages[key]) pages[key].classList.remove('hidden');
  state.currentPage = key;
  history.pushState({page:key}, '', `#${key}`);
}
window.addEventListener('popstate', (e)=> {
  const page = (e.state && e.state.page) || location.hash.replace('#','') || 'home';
  if (pages[page]) showPage(page);
});

/////////////////////// Small fetch helpers ///////////////////////
async function postJSON(url, obj) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {'Content-Type':'application/json'},
    body: JSON.stringify(obj)
  });
  const data = await res.json().catch(()=>({}));
  if (!res.ok) throw data;
  return data;
}
async function getJSON(url) {
  const res = await fetch(url);
  const data = await res.json().catch(()=>({}));
  if (!res.ok) throw data;
  return data;
}

/////////////////////// Wire home buttons ///////////////////////
document.addEventListener('DOMContentLoaded', ()=>{
  const initial = location.hash.replace('#','') || 'home';
  if (pages[initial]) showPage(initial); else showPage('home');

  // home controls
  const studentSignupBtn = $('student-signup-btn');
  const studentLoginBtn = $('student-login-btn');
  const teacherBtn = $('teacher-btn');
  if (studentSignupBtn) studentSignupBtn.addEventListener('click', ()=> showPage('signup'));
  if (studentLoginBtn) studentLoginBtn.addEventListener('click', ()=> showPage('login'));
  if (teacherBtn) teacherBtn.addEventListener('click', ()=> showPage('teacherLogin'));

  // back buttons
  const backSignup = $('back-to-home-from-signup');
  const backLogin = $('back-to-home-from-login');
  const backTeacherLogin = $('back-to-home-from-teacher-login');
  const backTeacher = $('back-to-home-from-teacher');
  if (backSignup) backSignup.addEventListener('click', ()=> showPage('home'));
  if (backLogin) backLogin.addEventListener('click', ()=> showPage('home'));
  if (backTeacherLogin) backTeacherLogin.addEventListener('click', ()=> showPage('home'));
  if (backTeacher) backTeacher.addEventListener('click', ()=> showPage('home'));

  // dashboard buttons
  const takeTestBtn = $('take-test-btn');
  const takeDemoBtn = $('take-demo-btn');
  const logoutBtn = $('logout-btn');
  if (takeTestBtn) takeTestBtn.addEventListener('click', ()=> {
    if (!state.userProfile) { alert('Please login first'); showPage('login'); return; }
    startIQForUser();
  });
  if (takeDemoBtn) takeDemoBtn.addEventListener('click', ()=> {
    if (!state.userProfile) { alert('Please login first'); showPage('login'); return; }
    populateDemoForUser();
    showPage('demo');
  });
  if (logoutBtn) logoutBtn.addEventListener('click', ()=> { state.userProfile = null; showPage('home'); });

  // demo controls
  const startDemo = $('start-demo'); const stopDemo = $('stop-demo');
  if (startDemo) startDemo.addEventListener('click', ()=> startMoodCapture());
  if (stopDemo) stopDemo.addEventListener('click', ()=> stopMoodCapture());
});

/////////////////////// Signup / Login / Teacher login ///////////////////////
const signupForm = $('signup-form');
if (signupForm) {
  signupForm.addEventListener('submit', async (e)=> {
    e.preventDefault();
    const firstName = $('firstName').value.trim();
    const lastName = $('lastName').value.trim();
    const parentEmail = $('parentEmail').value.trim();
    const studentEmail = $('studentEmail').value.trim();
    const password = $('password').value;
    const confirm = $('confirmPassword').value;
    const phone = $('phone').value.trim();
    const grade = $('grade').value;
    if (!firstName||!lastName||!parentEmail||!password||!confirm||!phone||!grade) { alert('Please fill required fields'); return; }
    if (password !== confirm) { alert('Passwords do not match'); return; }
    if (password.length < 6) { alert('Password min 6 chars'); return; }
    try {
      await postJSON(SIGNUP_API, {
        first_name: firstName, last_name: lastName, parent_email: parentEmail,
        student_email: studentEmail || null, phone: phone, grade_group: grade, password: password
      });
      alert('Signup successful — please login.');
      // prefill login form
      const loginEmailEl = $('loginEmail'); if (loginEmailEl) loginEmailEl.value = parentEmail;
      showPage('login');
    } catch (err) {
      console.error('signup err', err);
      alert(err.error || 'Signup failed');
    }
  });
}

const loginForm = $('login-form');
// student login handler (improved error reporting)
if (loginForm) {
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;
    if (!email || !password) { alert('Email and password required'); return; }

    try {
      const res = await fetch(LOGIN_API, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ email, password })
      });

      // try to parse body even on non-200
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        // show more details in console and in alert so you can debug quickly
        console.error('Login failed', res.status, payload);
        const msg = payload && (payload.error || payload.detail) ? `${payload.error || ''} ${payload.detail || ''}`.trim() : `Login failed (status ${res.status})`;
        alert(msg);
        return;
      }

      // success
      console.log('Login response', payload);
      state.userProfile = payload.profile || null;
      // populate dashboard name
      const nameEl = document.getElementById('student-name');
      if (nameEl && state.userProfile) nameEl.textContent = `${state.userProfile.first_name || ''} ${state.userProfile.last_name || ''}`.trim();

      // expose globally for backward compatibility
      if (window.__edu_set_profile) window.__edu_set_profile(state.userProfile);
      showPage('dashboard');
    } catch (err) {
      // network / parse error
      console.error('Login exception:', err);
      alert(`Server error: ${err && err.message ? err.message : err}`);
    }
  });
}


const teacherLoginForm = $('teacher-login-form');
if (teacherLoginForm) {
  teacherLoginForm.addEventListener('submit', async (e)=> {
    e.preventDefault();
    const email = $('teacherLoginEmail').value.trim();
    const password = $('teacherLoginPassword').value;
    if (!email||!password) { alert('Email & password required'); return; }
    try {
      const resp = await postJSON(LOGIN_API, { email, password });
      if (resp.user_type === 'teacher') {
        // load students
        await loadStudentsForTeacher();
        showPage('teacher');
      } else {
        alert('This account is not a teacher account');
      }
    } catch (err) {
      console.error('teacher login err', err);
      alert(err.error || 'Login failed');
    }
  });
}

/////////////////////// Teacher: load students ///////////////////////
async function loadStudentsForTeacher() {
  try {
    const data = await getJSON(STUDENTS_API);
    const students = data.students || [];
    renderStudentsTable(students);
    $('total-students') && ($('total-students').textContent = students.length || 0);
    const iqList = students.map(s=>s.iq_score).filter(v=>typeof v==='number');
    const eqList = students.map(s=>s.eq_score).filter(v=>typeof v==='number');
    $('avg-iq') && ($('avg-iq').textContent = iqList.length ? Math.round((iqList.reduce((a,b)=>a+b,0)/iqList.length)*100)/100 : 0);
    $('avg-eq') && ($('avg-eq').textContent = eqList.length ? Math.round((eqList.reduce((a,b)=>a+b,0)/eqList.length)*100)/100 : 0);
    $('fast-learners') && ($('fast-learners').textContent = students.filter(s=>s.learning_pace==='fast').length || 0);
  } catch (err) {
    console.error('load students err', err);
    if ($('students-table-body')) $('students-table-body').innerHTML = '<tr><td colspan="9">Could not load students</td></tr>';
  }
}

function renderStudentsTable(students) {
  const tbody = $('students-table-body');
  if (!tbody) return;
  tbody.innerHTML = '';
  if (!students || !students.length) { tbody.innerHTML = '<tr><td colspan="9">No students found</td></tr>'; return; }
  students.forEach(s=>{
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${s.id}</td>
      <td>${s.first_name} ${s.last_name}</td>
      <td>${s.grade_group || ''}</td>
      <td>${s.parent_email || ''}</td>
      <td>${s.signup_date ? (new Date(s.signup_date)).toLocaleString() : ''}</td>
      <td>${s.iq_score !== null ? s.iq_score : ''}</td>
      <td>${s.eq_score !== null ? s.eq_score : ''}</td>
      <td>${s.learning_pace || ''}</td>
      <td><button class="view-detail-btn" data-id="${s.id}">View</button></td>
    `;
    tbody.appendChild(tr);
  });
  Array.from(document.getElementsByClassName('view-detail-btn')).forEach(btn=>{
    btn.addEventListener('click', ()=> openStudentModal(btn.dataset.id));
  });
}

async function openStudentModal(id) {
  try {
    const data = await getJSON(STUDENTS_API);
    const s = (data.students||[]).find(x => String(x.id) === String(id));
    if (!s) return alert('Student not found');
    $('detail-name').textContent = `${s.first_name} ${s.last_name}`;
    $('detail-grade').textContent = s.grade_group || '';
    $('detail-parent-email').textContent = s.parent_email || '';
    $('detail-student-email').textContent = s.student_email || '';
    $('detail-phone').textContent = s.phone || '';
    $('detail-signup-date').textContent = s.signup_date ? new Date(s.signup_date).toLocaleString(): '';
    $('detail-iq-score').textContent = s.iq_score !== null ? s.iq_score : '--';
    $('detail-eq-score').textContent = s.eq_score !== null ? s.eq_score : '--';
    $('detail-pace').textContent = s.learning_pace || '--';
    const moodDetails = $('mood-details');
    if (moodDetails) {
      moodDetails.innerHTML = '';
      if (s.mood_data && Array.isArray(s.mood_data) && s.mood_data.length) {
        const counts = s.mood_data.reduce((acc,m)=>{ acc[m]=(acc[m]||0)+1; return acc; }, {});
        moodDetails.innerHTML = `<pre>${JSON.stringify(counts,null,2)}</pre>`;
      } else moodDetails.textContent = 'No mood data';
    }
    $('student-modal') && $('student-modal').classList.remove('hidden');
  } catch (err) {
    console.error('open modal err', err);
    alert('Could not open modal');
  }
}
$('close-modal') && $('close-modal').addEventListener('click', ()=> $('student-modal').classList.add('hidden'));

/////////////////////// Mood capture (camera -> server) ///////////////////////
let moodInterval = null;
const videoFeed = $('video-feed');
const moodDisplay = $('mood-display');
const attentionAlert = $('attention-alert');

function captureFrameBase64(videoEl) {
  try {
    const w = videoEl.videoWidth || 320; const h = videoEl.videoHeight || 240;
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d'); ctx.drawImage(videoEl, 0, 0, w, h);
    return canvas.toDataURL('image/png').split(',')[1];
  } catch (e) { console.error('capture error', e); return null; }
}

async function analyzeFrame(videoEl) {
  const base64 = captureFrameBase64(videoEl); if (!base64) return;
  try {
    const res = await fetch(MOOD_API, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ image_base64: base64 }) });
    if (!res.ok) return;
    const data = await res.json();
    if (moodDisplay) moodDisplay.textContent = `Mood: ${data.mood} (${Math.round(data.confidence*100)}%)`;
    if (state.quizStage === 'eq') {
      state.moodData.push(data.mood);
      if (!data.attention) {
        state.attentionWarnings++;
        if (attentionAlert) { attentionAlert.classList.remove('hidden'); setTimeout(()=> attentionAlert.classList.add('hidden'), 2500); }
      }
    }
  } catch (err) { console.error('analyze err', err); }
}

function startMoodCapture() {
  state.moodData = []; state.attentionWarnings = 0;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { alert('Camera not supported'); return; }
  navigator.mediaDevices.getUserMedia({ video:true }).then(stream => {
    if (!videoFeed) return;
    videoFeed.srcObject = stream; videoFeed.play().catch(()=>{});
    if (moodInterval) clearInterval(moodInterval);
    moodInterval = setInterval(()=> analyzeFrame(videoFeed), FRAME_INTERVAL_MS);
  }).catch(err=> { console.error('camera err', err); alert('Could not access camera'); });
}

function stopMoodCapture() {
  if (moodInterval) { clearInterval(moodInterval); moodInterval = null; }
  if (videoFeed && videoFeed.srcObject) { videoFeed.srcObject.getTracks().forEach(t=>t.stop()); videoFeed.srcObject = null; }
}

/////////////////////// Quiz data & logic ///////////////////////
const QUESTIONS = {
  "1-3": {
    iq: [
      { q: "What is 2 + 3?", opts: ["4","5","6","3"], correct: 1 },
      { q: "Which one is a fruit?", opts: ["Carrot","Apple","Potato","Onion"], correct: 1 },
      { q: "How many legs does a spider have?", opts: ["6","8","10","4"], correct: 1 }
    ],
    eq: [
      { q: "If a friend is sad, what would you do?", opts: ["Laugh","Ask","Ignore","Take toy"], scoreMap:[0,2,0,0] },
      { q: "Someone shares snack with you. You feel:", opts:["Happy","Angry","Jealous","Bored"], scoreMap:[2,0,0,0] },
      { q: "Your friend made a mistake. You:", opts:["Blame","Help","Tell others","Walk away"], scoreMap:[0,2,0,0] }
    ]
  },
  "4-6": {
    iq: [
      { q: "What is 12 × 3?", opts:["36","15","24","30"], correct:0 },
      { q: "Which planet is Red Planet?", opts:["Earth","Venus","Mars","Jupiter"], correct:2 },
      { q: "Opposite of 'ancient'?", opts:["Old","Modern","Historic","Venerable"], correct:1 }
    ],
    eq: [
      { q:"Classmate nervous for exam. You:", opts:["Tease","Offer tips","Ignore","Wrong tip"], scoreMap:[0,2,0,0] },
      { q:"Someone achieves something, you:", opts:["Proud","Envious","Indifferent","Unhappy"], scoreMap:[2,0,0,0] },
      { q:"Teammate mistake, you:", opts:["Blame","Help","Take credit","Quit"], scoreMap:[0,2,0,0] }
    ]
  },
  "7-10": {
    iq: [
      { q:"Solve 3x+5=20. x=?", opts:["5","6","7","8"], correct:1 },
      { q:"Most abundant gas?", opts:["Oxygen","Nitrogen","CO2","Hydrogen"], correct:1 },
      { q:"Who wrote Romeo and Juliet?", opts:["Dickens","Shakespeare","Austen","Twain"], correct:1 }
    ],
    eq: [
      { q:"Peer unfairly treated, you:", opts:["Stand up","Stay silent","Join others","Gloat"], scoreMap:[2,0,0,0] },
      { q:"Receive constructive criticism:", opts:["Defend","Reflect","Ignore","Retaliate"], scoreMap:[0,2,0,0] },
      { q:"Friend shares secret, you:", opts:["Share","Keep & support","Use it","Ignore"], scoreMap:[0,2,0,0] }
    ]
  }
};

// quiz UI refs
const quizTitleEl = $('quiz-type'), quizProgressEl = $('quiz-progress'),
      questionTextEl = $('question-text'), optionsContainer = $('options-container'),
      prevBtn = $('prev-btn'), nextBtn = $('next-btn'), submitQuizBtn = $('submit-quiz');

// render question
function renderQuestion() {
  const q = state.quizQuestions[state.quizIndex];
  if (!q) return;
  if (quizTitleEl) quizTitleEl.textContent = state.quizStage === 'iq' ? 'IQ Quiz' : 'EQ Quiz';
  if (quizProgressEl) quizProgressEl.textContent = `Question ${state.quizIndex+1} of ${state.quizQuestions.length}`;
  if (questionTextEl) questionTextEl.textContent = q.q;
  if (!optionsContainer) return;
  optionsContainer.innerHTML = '';
  q.opts.forEach((opt, idx)=>{
    const btn = document.createElement('button');
    btn.className = 'option-btn';
    btn.textContent = opt;
    btn.dataset.option = idx;
    if (state.quizAnswers[state.quizIndex] === idx) btn.classList.add('selected');
    btn.addEventListener('click', ()=>{
      state.quizAnswers[state.quizIndex] = idx;
      Array.from(optionsContainer.children).forEach(c => c.classList.remove('selected'));
      btn.classList.add('selected');
      setTimeout(()=> {
        if (state.quizIndex < state.quizQuestions.length - 1) goToQuestion(state.quizIndex + 1);
        else {
          if (state.quizStage === 'iq') finishIQThenStartEQ();
          else if (state.quizStage === 'eq') submitQuizBtn && submitQuizBtn.classList.remove('hidden');
        }
      }, 250);
    });
    optionsContainer.appendChild(btn);
  });
  prevBtn && (prevBtn.disabled = state.quizIndex === 0);
  nextBtn && (nextBtn.disabled = state.quizIndex === state.quizQuestions.length -1);
  if (state.quizStage === 'eq') {
    if (submitQuizBtn) submitQuizBtn.classList.toggle('hidden', state.quizIndex !== state.quizQuestions.length-1);
  } else { submitQuizBtn && submitQuizBtn.classList.add('hidden'); }
}
function goToQuestion(i) { state.quizIndex = i; renderQuestion(); }
prevBtn && prevBtn.addEventListener('click', ()=> { if (state.quizIndex>0) goToQuestion(state.quizIndex-1); });
nextBtn && nextBtn.addEventListener('click', ()=> { if (state.quizIndex < state.quizQuestions.length-1) goToQuestion(state.quizIndex+1); });

function computeIQScore(qs, ans) {
  let correct = 0;
  qs.forEach((q,i)=>{ if (typeof q.correct !== 'undefined' && ans[i] === q.correct) correct++; });
  return Math.round((correct/qs.length)*100);
}
function computeEQScore(qs, ans) {
  let total = 0; let maxPossible = 0;
  qs.forEach((q,i)=>{ const m = q.scoreMap || []; maxPossible += Math.max(...m,2); const idx = ans[i]; if (typeof idx!=='undefined' && m[idx]) total += m[idx]; });
  return maxPossible ? Math.round((total/maxPossible)*100) : 0;
}

function startIQForUser() {
  const gg = (state.userProfile && state.userProfile.grade_group) || '4-6';
  const data = QUESTIONS[gg] || QUESTIONS['4-6'];
  state.quizStage = 'iq'; state.quizQuestions = data.iq.map(x=>({...x})); state.quizAnswers = new Array(state.quizQuestions.length); state.quizIndex = 0;
  showPage('quiz'); renderQuestion();
}

function finishIQThenStartEQ() {
  state.lastIQScore = computeIQScore(state.quizQuestions, state.quizAnswers);
  const gg = (state.userProfile && state.userProfile.grade_group) || '4-6';
  const data = QUESTIONS[gg] || QUESTIONS['4-6'];
  state.quizStage = 'eq'; state.quizQuestions = data.eq.map(x=>({...x})); state.quizAnswers = new Array(state.quizQuestions.length); state.quizIndex = 0;
  // start mood capture
  startMoodCapture();
  renderQuestion();
}

submitQuizBtn && submitQuizBtn.addEventListener('click', async ()=>{
  if (state.quizStage !== 'eq') return;
  const eqScore = computeEQScore(state.quizQuestions, state.quizAnswers);
  const iqScore = state.lastIQScore || computeIQScore(state.quizQuestions, state.quizAnswers);
  stopMoodCapture();
  // save to server
  try { await postJSON(STUDENT_RESULT_API, { parent_email: state.userProfile && state.userProfile.parent_email, iq_score: iqScore, eq_score: eqScore, learning_pace: 'medium', mood_data: state.moodData }); }
  catch(e){ console.warn('save result failed', e); }
  // show results
  showPage('results');
  $('iq-results') && ($('iq-results').innerHTML = `<p>IQ Score: ${iqScore}</p>`);
  $('eq-results') && ($('eq-results').innerHTML = `<p>EQ Score: ${eqScore}</p>`);
  $('mood-results') && ($('mood-results').innerHTML = `<p>Mood captured: ${JSON.stringify(state.moodData.slice(-50))}</p>`);
  // reset
  state.quizStage = null; state.quizQuestions = []; state.quizAnswers = []; state.quizIndex = 0; state.lastIQScore = null;
});

/////////////////////// Demo lessons ///////////////////////
const DEMO_LESSONS = {
  "1-3": [ {id:"kXYiU_JCYtU", title:"Fun Numbers & Counting", desc:"Playful counting."}, {id:"sGm3z7Z6hXk", title:"Basic Shapes", desc:"Learn shapes."} ],
  "4-6": [ {id:"dQw4w9WgXcQ", title:"Intro to Fractions", desc:"Visual fractions."}, {id:"3JZ_D3ELwOQ", title:"Solar System", desc:"Planets tour."} ],
  "7-10": [ {id:"e-ORhEE9VVg", title:"Intro to Algebra", desc:"Basic algebra."}, {id:"kXYiU_JCYtU", title:"Biology: Cells", desc:"Cells overview."} ]
};

function populateDemoForUser() {
  const gg = (state.userProfile && state.userProfile.grade_group) || '4-6';
  const lessons = DEMO_LESSONS[gg] || DEMO_LESSONS['4-6'];
  const agendaList = $('demo-agenda-list'), spotlight = $('demo-spotlight-text'), demoMissions = $('demo-missions'), resources = $('demo-resources-list'), videoContainer = document.querySelector('.video-container');
  if (spotlight) spotlight.textContent = `Spotlight: ${lessons[0].title} — ${lessons[0].desc}`;
  if (agendaList) { agendaList.innerHTML = ''; lessons.forEach((l,i)=> { const li = document.createElement('li'); li.innerHTML = `<strong>${i+1}. ${l.title}</strong><p>${l.desc}</p><button class="play-lesson-btn" data-id="${l.id}">Play</button>`; agendaList.appendChild(li); }); Array.from(document.getElementsByClassName('play-lesson-btn')).forEach(b=>b.addEventListener('click', e=> playLessonByYouTubeId(b.dataset.id))); }
  if (resources) { resources.innerHTML=''; lessons.forEach(l=>{ const li=document.createElement('li'); li.innerHTML=`<img src="https://img.youtube.com/vi/${l.id}/mqdefault.jpg"/><div><strong>${l.title}</strong><button class="resource-play" data-id="${l.id}">Play</button></div>`; resources.appendChild(li); }); Array.from(document.getElementsByClassName('resource-play')).forEach(b=>b.addEventListener('click', ()=> playLessonByYouTubeId(b.dataset.id))); }
  if (demoMissions) { demoMissions.innerHTML=''; ['Answer 3 questions','Watch spotlight','Try one activity'].forEach((m,i)=>{ const div=document.createElement('div'); div.innerHTML=`<span>${m}</span> <button class="mission-btn">Mark Done</button>`; demoMissions.appendChild(div); }); Array.from(document.getElementsByClassName('mission-btn')).forEach(btn=>btn.addEventListener('click', ()=> { btn.textContent='Done ✓'; btn.disabled=true; })); }
  // leave videoContainer as-is; play will replace with iframe
}

function playLessonByYouTubeId(id) {
  const videoContainer = document.querySelector('.video-container');
  if (!videoContainer) return;
  videoContainer.innerHTML = `<iframe width="100%" height="100%" src="https://www.youtube.com/embed/${id}?autoplay=1" allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe><button id="restore-demo-video" class="control-btn" style="margin-top:8px;">Restore Demo Video</button>`;
  const restore = $('restore-demo-video');
  if (restore) restore.addEventListener('click', ()=> { // restore original video tag quickly
    videoContainer.innerHTML = `<video id="demo-video" autoplay playsinline muted loop data-default-video="https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4" src="https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4">Your browser does not support the video tag.</video>`; });
}

/////////////////////// Save results helper (used by other flows) ///////////////////////
async function saveResultsToServer(iqScore, eqScore, learningPace) {
  const parentEmail = state.userProfile && state.userProfile.parent_email;
  if (!parentEmail) return;
  try {
    await postJSON(STUDENT_RESULT_API, { parent_email: parentEmail, iq_score: iqScore, eq_score: eqScore, learning_pace: learningPace, mood_data: state.moodData });
  } catch (err) { console.warn('save results err', err); }
}

/////////////////////// Modal utilities already exist in HTML ///////////////////////
$('close-modal') && $('close-modal').addEventListener('click', ()=> $('student-modal').classList.add('hidden'));
$('contact-parent') && $('contact-parent').addEventListener('click', ()=> alert('Open email client to contact parent.'));
$('download-report') && $('download-report').addEventListener('click', ()=> {
  const name = $('detail-name').textContent || 'student';
  const details = $('mood-details').innerText || '';
  const blob = new Blob([`Report for ${name}\n\n${details}`], { type:'text/plain' });
  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href=url; a.download = `${name.replace(/\s+/g,'_')}_report.txt`; a.click(); URL.revokeObjectURL(url);
});

/////////////////////// Small backward-compat exposure ///////////////////////
window.__edu_set_profile = function(profile) { state.userProfile = profile; const nameEl = $('student-name'); if (nameEl && profile) nameEl.textContent = `${profile.first_name||''} ${profile.last_name||''}`.trim(); };

/////////////////////// Ensure mood capture functions exist (no-op fallbacks) ///////////////////////
if (typeof startMoodCapture !== 'function') window.startMoodCapture = function(){ console.warn('startMoodCapture missing'); };
if (typeof stopMoodCapture !== 'function') window.stopMoodCapture = function(){ console.warn('stopMoodCapture missing'); };

/////////////////////// End of app.js ///////////////////////

