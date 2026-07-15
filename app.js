
const state = {
  questions: [],
  currentUser: null,
  currentProfile: null,
  currentSubscription: null,
  examQuestions: [],
  answers: {},
  flagged: new Set(),
  currentIndex: 0,
  durationSeconds: 0,
  remainingSeconds: 0,
  timerId: null,
  examMode: "Práctica",
  currentAttemptId: null,
  startedAt: null,
  lastResult: null
};

const $ = (id) => document.getElementById(id);
const views = [...document.querySelectorAll(".view")];

function showView(name){
  views.forEach(v => v.classList.toggle("active", v.id === `view-${name}`));
  window.scrollTo({top:0, behavior:"smooth"});
}

function toast(message){
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(el._timer);
  el._timer = setTimeout(()=>el.classList.remove("show"), 3200);
}

function escapeHtml(value=""){
  return String(value).replace(/[&<>"']/g, m=>({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"
  }[m]));
}

document.querySelectorAll("[data-go]").forEach(btn=>{
  btn.addEventListener("click", ()=>showView(btn.dataset.go));
});

function switchAuth(tab){
  document.querySelectorAll(".tab").forEach(t=>t.classList.toggle("active", t.dataset.authTab===tab));
  $("loginForm").classList.toggle("active", tab==="login");
  $("registerForm").classList.toggle("active", tab==="register");
}
document.querySelectorAll(".tab").forEach(t=>t.addEventListener("click",()=>switchAuth(t.dataset.authTab)));

$("btnLoginHeader").addEventListener("click", ()=>{showView("auth"); switchAuth("login")});
$("btnRegisterHeader").addEventListener("click", ()=>{showView("auth"); switchAuth("register")});
$("btnStartHero").addEventListener("click", ()=>{showView("auth"); switchAuth("register")});
$("btnDemo").style.display = "none";
$("btnDemoAuth").style.display = "none";

document.querySelectorAll(".buy-plan").forEach(btn=>{
  btn.addEventListener("click", ()=>{
    toast(`Plan ${btn.dataset.plan} seleccionado. Regístrate para continuar.`);
    showView("auth");
    switchAuth("register");
  });
});

async function registerUser(){
  const nombre = $("registerName").value.trim();
  const email = $("registerEmail").value.trim();
  const telefono = $("registerPhone").value.trim();
  const password = $("registerPassword").value;

  const { data, error } = await supabaseClient.auth.signUp({
    email,
    password,
    options: {
      data: { nombre, telefono }
    }
  });
  if(error) throw error;

  if(data.session){
    await loadAuthenticatedUser();
    showView("dashboard");
    toast("Cuenta creada. Tu acceso está pendiente de activación.");
  }else{
    toast("Cuenta creada. Revisa tu correo para confirmar el registro.");
    switchAuth("login");
  }
}

$("registerForm").addEventListener("submit", async e=>{
  e.preventDefault();
  try{
    await registerUser();
  }catch(error){
    console.error(error);
    toast(error.message || "No se pudo crear la cuenta.");
  }
});

$("loginForm").addEventListener("submit", async e=>{
  e.preventDefault();
  try{
    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email:$("loginEmail").value.trim(),
      password:$("loginPassword").value
    });
    if(error) throw error;
    await loadAuthenticatedUser();
    showView("dashboard");
    toast("Bienvenido a FORZA");
  }catch(error){
    console.error(error);
    toast(error.message || "Credenciales incorrectas.");
  }
});

$("btnLogout").addEventListener("click", async ()=>{
  await supabaseClient.auth.signOut();
  state.currentUser = null;
  state.currentProfile = null;
  state.currentSubscription = null;
  state.questions = [];
  showView("inicio");
  toast("Sesión cerrada");
});

async function loadAuthenticatedUser(){
  const { data:{ user }, error } = await supabaseClient.auth.getUser();
  if(error) throw error;
  state.currentUser = user;

  const { data:profile, error:profileError } = await supabaseClient
    .from("perfiles")
    .select("id,nombre,telefono,rol,estado,created_at")
    .eq("id", user.id)
    .single();
  if(profileError) throw profileError;
  state.currentProfile = profile;

  const { data:subscriptions, error:subError } = await supabaseClient
    .from("suscripciones")
    .select("id,fecha_inicio,fecha_vencimiento,activa,planes(nombre,precio,duracion_dias)")
    .eq("usuario_id", user.id)
    .eq("activa", true)
    .order("created_at", {ascending:false})
    .limit(1);
  if(subError) throw subError;
  state.currentSubscription = subscriptions?.[0] || null;

  await refreshDashboard();
  await loadQuestionsIfAllowed();
}

function subscriptionIsValid(){
  const p = state.currentProfile;
  const s = state.currentSubscription;
  if(!p || p.estado !== "activo" || !s || !s.activa) return false;
  return !s.fecha_vencimiento || new Date(s.fecha_vencimiento) > new Date();
}

async function loadQuestionsIfAllowed(){
  state.questions = [];
  if(!subscriptionIsValid()) {
    populateSubjects();
    return;
  }

  const pageSize = 1000;
  let from = 0;
  let all = [];

  while(true){
    const { data, error } = await supabaseClient
      .from("preguntas")
      .select("id,codigo,tipo_materia,materia,numero,pregunta,alternativa_a,alternativa_b,alternativa_c,alternativa_d,alternativa_e,indice_correcta,respuesta_oficial,ubicacion_normativa")
      .eq("activa", true)
      .range(from, from + pageSize - 1);

    if(error) throw error;
    all = all.concat(data || []);
    if(!data || data.length < pageSize) break;
    from += pageSize;
  }

  state.questions = all.map(q=>({
    ...q,
    alternativas:[
      q.alternativa_a,
      q.alternativa_b,
      q.alternativa_c,
      q.alternativa_d,
      q.alternativa_e
    ],
    ubicacion:q.ubicacion_normativa
  }));
  populateSubjects();
}

function populateSubjects(){
  const subjects = [...new Set(state.questions.map(q=>q.materia))].sort();
  $("subjectSelect").innerHTML = subjects.length
    ? subjects.map(s=>`<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("")
    : `<option value="">Sin materias disponibles</option>`;
}

async function refreshDashboard(){
  if(!state.currentUser || !state.currentProfile) return;

  $("welcomeTitle").textContent = `Hola, ${state.currentProfile.nombre || state.currentUser.email}`;
  const valid = subscriptionIsValid();
  const planName = state.currentSubscription?.planes?.nombre || "Sin plan";
  const expiry = state.currentSubscription?.fecha_vencimiento
    ? new Date(state.currentSubscription.fecha_vencimiento).toLocaleDateString("es-PE")
    : state.currentSubscription ? "Sin vencimiento" : "Pendiente";

  $("subscriptionText").textContent =
    `${planName} • ${state.currentProfile.estado} • ${expiry}`;

  document.querySelectorAll("#view-dashboard .active-text").forEach(el=>{
    el.textContent = valid ? "ACTIVO" : state.currentProfile.estado.toUpperCase();
    el.style.color = valid ? "#18794e" : "#b42318";
  });

  $("btnOfficialExam").disabled = !valid;
  $("btnPractice").disabled = !valid;
  if(!valid){
    $("btnOfficialExam").title = "Tu cuenta necesita estar activa y tener una suscripción vigente.";
    $("btnPractice").title = "Tu cuenta necesita estar activa y tener una suscripción vigente.";
  }

  const { data:history, error } = await supabaseClient
    .from("intentos")
    .select("id,modalidad,puntaje,fecha_inicio,fecha_fin")
    .eq("usuario_id", state.currentUser.id)
    .order("fecha_inicio", {ascending:false})
    .limit(30);

  if(error){
    console.error(error);
    return;
  }

  $("attemptCount").textContent = history.length;
  $("lastScore").textContent = history.length ? history[0].puntaje : "—";
  $("bestScore").textContent = history.length ? Math.max(...history.map(x=>x.puntaje)) : "—";
  $("historyList").innerHTML = history.length
    ? history.slice(0,6).map(h=>`
      <div class="history-item">
        <div>
          <strong>${escapeHtml(h.modalidad)}</strong>
          <div><small>${new Date(h.fecha_inicio).toLocaleString("es-PE")}</small></div>
        </div>
        <strong>${h.puntaje}/100</strong>
      </div>`).join("")
    : `<p class="empty">Todavía no tienes intentos guardados.</p>`;
}

function shuffle(array){
  const copy=[...array];
  for(let i=copy.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [copy[i],copy[j]]=[copy[j],copy[i]];
  }
  return copy;
}

function prepareQuestion(q){
  const alternatives = q.alternativas.map((text, index)=>({
    text, originalIndex:index+1
  }));
  return {...q, displayAlternatives:shuffle(alternatives)};
}

async function createAttempt({mode, subject, count, minutes}){
  const { data, error } = await supabaseClient
    .from("intentos")
    .insert({
      usuario_id:state.currentUser.id,
      modalidad:mode,
      materia:subject || null,
      cantidad_preguntas:count,
      duracion_segundos:minutes ? minutes*60 : null
    })
    .select("id")
    .single();

  if(error) throw error;
  return data.id;
}

async function startExam({mode, subject=null, count=10, minutes=0}){
  if(!subscriptionIsValid()){
    toast("Tu cuenta no tiene una suscripción activa.");
    return;
  }
  if(!state.questions.length){
    toast("No se pudieron cargar las preguntas.");
    return;
  }

  let pool = subject ? state.questions.filter(q=>q.materia===subject) : state.questions;
  state.examQuestions = shuffle(pool).slice(0, Math.min(count,pool.length)).map(prepareQuestion);
  state.answers = {};
  state.flagged = new Set();
  state.currentIndex = 0;
  state.examMode = mode;
  state.durationSeconds = minutes*60;
  state.remainingSeconds = state.durationSeconds;
  state.startedAt = new Date();

  try{
    state.currentAttemptId = await createAttempt({
      mode, subject, count:state.examQuestions.length, minutes
    });
  }catch(error){
    console.error(error);
    toast("No se pudo crear el intento.");
    return;
  }

  clearInterval(state.timerId);
  if(minutes>0) state.timerId=setInterval(tickTimer,1000);
  renderExam();
  showView("exam");
}

$("btnOfficialExam").addEventListener("click", ()=>startExam({
  mode:"Simulacro oficial",
  count:100,
  minutes:120
}));
$("btnPractice").addEventListener("click", ()=>showView("config"));
$("btnBeginPractice").addEventListener("click", ()=>startExam({
  mode:"Práctica por materia",
  subject:$("subjectSelect").value,
  count:Number($("questionCountSelect").value),
  minutes:Number($("timeSelect").value)
}));

function tickTimer(){
  state.remainingSeconds--;
  updateTimer();
  if(state.remainingSeconds<=0){
    clearInterval(state.timerId);
    finishExam(true);
  }
}

function updateTimer(){
  if(!state.durationSeconds){
    $("timer").textContent="Sin límite";
    return;
  }
  const h=Math.floor(state.remainingSeconds/3600);
  const m=Math.floor((state.remainingSeconds%3600)/60);
  const s=state.remainingSeconds%60;
  $("timer").textContent=[h,m,s].map(v=>String(v).padStart(2,"0")).join(":");
}

function renderExam(){
  const q=state.examQuestions[state.currentIndex];
  if(!q) return;
  $("examModeLabel").textContent=state.examMode;
  $("questionProgress").textContent=`Pregunta ${state.currentIndex+1} de ${state.examQuestions.length}`;
  $("questionSubject").textContent=q.materia;
  $("questionText").textContent=q.pregunta;
  $("progressBar").style.width=`${((state.currentIndex+1)/state.examQuestions.length)*100}%`;
  updateTimer();

  $("optionsContainer").innerHTML=q.displayAlternatives.map((opt,i)=>{
    const selected = state.answers[state.currentIndex]===opt.originalIndex;
    return `
      <button class="option ${selected?"selected":""}" data-answer="${opt.originalIndex}">
        <span class="option-letter">${String.fromCharCode(65+i)}</span>
        <span>${escapeHtml(opt.text)}</span>
      </button>`;
  }).join("");

  document.querySelectorAll("[data-answer]").forEach(btn=>{
    btn.addEventListener("click",()=>{
      state.answers[state.currentIndex]=Number(btn.dataset.answer);
      renderExam();
    });
  });

  $("btnPrev").disabled=state.currentIndex===0;
  $("btnNext").textContent=state.currentIndex===state.examQuestions.length-1?"Revisar":"Siguiente";
  $("btnFlag").textContent=state.flagged.has(state.currentIndex)?"Quitar marca":"Marcar para revisar";
  renderNavigator();
}

function renderNavigator(){
  $("questionNavigator").innerHTML=state.examQuestions.map((_,i)=>{
    const classes=[
      "nav-q",
      i===state.currentIndex?"current":"",
      state.answers[i]?"answered":"",
      state.flagged.has(i)?"flagged":""
    ].join(" ");
    return `<button class="${classes}" data-nav="${i}">${i+1}</button>`;
  }).join("");
  document.querySelectorAll("[data-nav]").forEach(btn=>{
    btn.addEventListener("click",()=>{
      state.currentIndex=Number(btn.dataset.nav);
      renderExam();
    });
  });
}

$("btnPrev").addEventListener("click",()=>{
  if(state.currentIndex>0){state.currentIndex--;renderExam();}
});
$("btnNext").addEventListener("click",()=>{
  if(state.currentIndex<state.examQuestions.length-1){state.currentIndex++;renderExam();}
  else toast("Revisa tus respuestas y finaliza cuando estés listo.");
});
$("btnFlag").addEventListener("click",()=>{
  if(state.flagged.has(state.currentIndex)) state.flagged.delete(state.currentIndex);
  else state.flagged.add(state.currentIndex);
  renderExam();
});
$("btnFinish").addEventListener("click",()=>{
  const answered=Object.keys(state.answers).length;
  const pending=state.examQuestions.length-answered;
  if(confirm(`Has respondido ${answered} preguntas. Quedan ${pending} pendientes. ¿Finalizar?`)){
    finishExam(false);
  }
});

async function persistExamResult(result){
  const elapsed = state.startedAt
    ? Math.max(0, Math.floor((Date.now() - state.startedAt.getTime()) / 1000))
    : null;

  const { error:updateError } = await supabaseClient
    .from("intentos")
    .update({
      correctas:result.correct,
      incorrectas:result.incorrect,
      sin_responder:result.blank,
      puntaje:result.score,
      duracion_segundos:elapsed,
      fecha_fin:new Date().toISOString()
    })
    .eq("id", state.currentAttemptId)
    .eq("usuario_id", state.currentUser.id);

  if(updateError) throw updateError;

  const answerRows = result.details.map(d=>({
    intento_id:state.currentAttemptId,
    pregunta_id:d.q.id,
    alternativa_seleccionada:d.selected,
    es_correcta:d.isCorrect,
    marcada_revision:state.flagged.has(d.index)
  }));

  const { error:answersError } = await supabaseClient
    .from("respuestas_intento")
    .insert(answerRows);

  if(answersError) throw answersError;
}

async function finishExam(auto=false){
  clearInterval(state.timerId);
  let correct=0;
  const details=state.examQuestions.map((q,index)=>{
    const selected=state.answers[index] || null;
    const isCorrect=selected===q.indice_correcta;
    if(isCorrect) correct++;
    return {q,index,selected,isCorrect};
  });
  const total=state.examQuestions.length;
  const score=Math.round((correct/total)*100);
  const blank=details.filter(d=>!d.selected).length;
  const result={
    mode:state.examMode,
    score,
    correct,
    incorrect:total-correct-blank,
    blank,
    total,
    date:new Date().toLocaleString("es-PE"),
    details
  };
  state.lastResult=result;

  try{
    await persistExamResult(result);
  }catch(error){
    console.error(error);
    toast("El resultado se mostró, pero no pudo guardarse completamente.");
  }

  renderResults(auto);
  await refreshDashboard();
  showView("results");
}

function renderResults(auto){
  const r=state.lastResult;
  $("resultScore").textContent=r.score;
  $("correctCount").textContent=r.correct;
  $("incorrectCount").textContent=r.incorrect;
  $("blankCount").textContent=r.blank;
  const passed=r.score>=65;
  $("resultStatus").textContent=passed?"APROBADO":"SIGUE PRACTICANDO";
  $("resultMessage").textContent=auto
    ?"El tiempo terminó y el examen se cerró automáticamente."
    : passed
      ?"Superaste la nota mínima de 65 puntos."
      :"Refuerza las materias con respuestas incorrectas y vuelve a intentarlo.";
  $("scoreCircle").style.borderColor=passed?"#18794e":"#f2b632";
  $("reviewSection").classList.add("hidden");
}

$("btnReview").addEventListener("click",()=>{
  const r=state.lastResult;
  $("reviewList").innerHTML=r.details.map((d,i)=>{
    const q=d.q;
    const selectedText=d.selected
      ? q.alternativas[d.selected-1]
      : "Sin responder";
    const correctText=q.alternativas[q.indice_correcta-1];
    return `
      <article class="card review-item ${d.isCorrect?"correct":"incorrect"}">
        <span class="question-meta">${escapeHtml(q.materia)} • Código ${escapeHtml(q.codigo)}</span>
        <h3>${i+1}. ${escapeHtml(q.pregunta)}</h3>
        <div class="answer-line ${d.isCorrect?"good":"bad"}">
          <b>Tu respuesta:</b> ${escapeHtml(selectedText)}
        </div>
        <div class="answer-line good">
          <b>Respuesta correcta:</b> ${escapeHtml(correctText)}
        </div>
        <p><b>Ubicación:</b> ${escapeHtml(q.ubicacion || "No indicada")}</p>
      </article>`;
  }).join("");
  $("reviewSection").classList.remove("hidden");
  $("reviewSection").scrollIntoView({behavior:"smooth"});
});

supabaseClient.auth.onAuthStateChange(async (event, session)=>{
  if(event === "SIGNED_OUT"){
    state.currentUser = null;
    return;
  }
  if(session?.user && !state.currentUser){
    try{
      await loadAuthenticatedUser();
    }catch(error){
      console.error(error);
    }
  }
});

window.addEventListener("DOMContentLoaded", async ()=>{
  try{
    const { data:{ session } } = await supabaseClient.auth.getSession();
    if(session){
      await loadAuthenticatedUser();
      showView("dashboard");
    }
  }catch(error){
    console.error(error);
    toast("No se pudo conectar con Supabase.");
  }
});
