/* 模型推理内核（原型用）
 * 真实系统中模型侧提供推理；应用端只透传 step/done，前端不直连模型侧；
 * 原型阶段按参考资料中的物理机理式复现推理逻辑，用于验证交互链路。
 * 标注「假设」的系数为资料未给出、由原型补充的取值。
 */
(function (global) {
  'use strict';

  const { AGENTS } = global.PipelineAgents;

  function log10(x) { return Math.log(Math.max(x, 1e-12)) / Math.LN10; }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function num(v) { return typeof v === 'number' ? v : parseFloat(v); }

  function gradeIndex(grade, list) {
    const i = list.indexOf(grade);
    return i < 0 ? 0 : i;
  }

  // 等级判定
  function corrosionLevel(rate) {
    if (rate < 0.1) return { label: '轻微', color: '#10b981', desc: '腐蚀速率 < 0.1 mm/a，常规监测即可' };
    if (rate < 1) return { label: '中等', color: '#f59e0b', desc: '腐蚀速率 0.1–1 mm/a，建议加强在线监测' };
    if (rate < 10) return { label: '严重', color: '#f97316', desc: '腐蚀速率 1–10 mm/a，需评估剩余寿命并干预' };
    return { label: '极严重', color: '#ef4444', desc: '腐蚀速率 > 10 mm/a，应立即采取控制措施' };
  }

  /* ---------------- 内腐蚀 ---------------- */
  function runInternalCorrosion(v) {
    const T = num(v.temperature);
    const pCO2 = num(v.co2_pp);
    const pH2S = num(v.h2s_pp);
    const factors = [];

    const vBase = Math.pow(10, 5.8 - 1710 / (T + 273) + 0.67 * log10(pCO2));

    let fT = 1;
    if (T < 60) fT = 1.0;
    else if (T <= 80) fT = 1 - 0.5 * (T - 60) / 20;
    else fT = 0.5;
    factors.push({ name: 'f_T 温度（FeCO₃ 膜保护）', value: fT, note: 'T<60:1.0；60–80 线性；>80:0.5' });

    let fH2S = 1 + 0.5 * log10(1 + pH2S * 1000);
    if (pH2S > 0.001) fH2S *= 0.8;
    factors.push({ name: 'f_H₂S 硫化氢', value: fH2S, note: pH2S > 0.001 ? '含 FeS 膜 ×0.8' : '无 FeS 膜' });

    const vel = num(v.flow_velocity);
    let fVel = 1 + 0.3 * log10(1 + vel);
    if (vel > 3) fVel *= 1.3;
    factors.push({ name: 'f_velocity 流速', value: fVel, note: vel > 3 ? '膜破坏 ×1.3' : '膜完整' });

    const regimeMap = { stratified: 1.0, wavy: 1.3, slug: 2.2, annular: 1.7, bubbly: 1.2 };
    const fRegime = regimeMap[v.flow_regime] || 1.0;
    factors.push({ name: 'f_flowregime 流型', value: fRegime, note: '分层1.0/波状1.3/段塞2.2/环状1.7/泡状1.2' });

    const sand = num(v.sand_content);
    const fSand = 1 + 2.0 * sand;
    factors.push({ name: 'f_sand 冲蚀', value: fSand, note: '1+2.0·含砂率' });

    const wc = num(v.water_cut);
    const fWc = wc < 30 ? 0.2 + 0.8 * wc / 30 : 1.0;
    factors.push({ name: 'f_watercut 含水率', value: fWc, note: '临界含水率 30%' });

    const cr = num(v.cr_content);
    const fCr = Math.exp(-0.3 * cr);
    factors.push({ name: 'f_Cr 富 Cr 膜', value: fCr, note: 'exp(−0.3·Cr)' });

    const grades = ['X52', 'X56', 'X60', 'X65', 'X70', 'X76', 'X80'];
    const fGrade = 1 + 0.02 * gradeIndex(v.steel_grade, grades);
    factors.push({ name: 'f_grade 钢级', value: fGrade, note: '1+0.02·idx（假设）' });

    const microMap = { 'F-P': 1.0, 'B': 0.9, 'M': 1.15, 'AF': 0.85, 'PF': 0.95 };
    const fMicro = microMap[v.microstructure] || 1.0;
    factors.push({ name: 'f_micro 显微组织', value: fMicro, note: '组织系数（假设）' });

    const weldMap = { seamless: 1.0, girth: 1.25, spiral: 1.1, longitudinal: 1.05 };
    const fWeld = weldMap[v.weld_joint] || 1.0;
    factors.push({ name: 'f_weld 焊接接头', value: fWeld, note: '接头系数（假设）' });

    const srb = num(v.srb), iob = num(v.iob);
    const fMIC = 1 + 0.01 * log10(1 + srb) + 0.008 * log10(1 + iob);
    factors.push({ name: 'f_MIC 微生物', value: fMIC, note: 'SRB + IOB 对数修正' });

    const cl = num(v.chloride);
    const fCl = 1 + 0.0001 * cl;
    factors.push({ name: 'f_Cl 氯离子', value: fCl, note: '1+0.0001·Cl' });

    const o2 = num(v.oxygen);
    const fO2 = 1 + 0.002 * o2;
    factors.push({ name: 'f_O₂ 氧含量', value: fO2, note: '1+0.002·O₂' });

    const ph = num(v.ph);
    const fPh = 1 + 0.3 * (7 - ph);
    factors.push({ name: 'f_pH 酸碱度', value: fPh, note: '1+0.3·(7−pH)' });

    let rate = vBase;
    factors.forEach(function (f) { rate *= f.value; });
    const raw = rate;
    rate = clamp(rate, 0.001, 50);

    return {
      outputs: [{ key: 'corrosion_rate', name: '内腐蚀速率', value: rate, unit: 'mm/a', digits: 3 }],
      base: { name: 'V_base De Waard-Milliams 基线', value: vBase, note: '10^(5.8 − 1710/(T+273) + 0.67·log₁₀p_CO₂)' },
      factors: factors,
      level: corrosionLevel(rate),
      derived: [
        { name: '基线速率 V_base', value: vBase.toFixed(3), unit: 'mm/a' },
        { name: '修正项乘积', value: (raw / vBase).toFixed(3), unit: '×' },
        { name: '截断前原始值', value: raw.toFixed(3), unit: 'mm/a', note: raw > 50 || raw < 0.001 ? '已截断至 [0.001, 50]' : '未触发截断' }
      ],
      implicit: ['总压力', '水含量', '碳源浓度'],
      chart: { type: 'factors' }
    };
  }

  /* ---------------- 外腐蚀 ---------------- */
  function runExternalCorrosion(v) {
    const factors = [];
    const rho = num(v.soil_resistivity);
    const vBase = 50 / Math.pow(rho, 0.8);

    const ph = num(v.soil_ph);
    let fPh;
    if (ph < 6) fPh = 1.5 + 0.3 * (6 - ph);
    else if (ph <= 8) fPh = 1.0;
    else fPh = 0.8 + 0.1 * (ph - 8);
    factors.push({ name: 'f_pH 土壤酸碱度', value: fPh, note: ph < 6 ? '酸性加速' : (ph > 8 ? '碱性减缓' : '中性') });

    const w = num(v.soil_moisture);
    const fMoist = 0.3 + 0.7 * Math.min(w / 30, 1);
    factors.push({ name: 'f_moisture 含水率', value: fMoist, note: '0.3+0.7·min(W/30,1)' });

    const cl = num(v.soil_chloride);
    const fCl = 1 + 0.002 * Math.sqrt(cl);
    factors.push({ name: 'f_Cl 土壤氯离子', value: fCl, note: '1+0.002·√Cl' });

    const eh = num(v.redox);
    let fRedox = 1 + 0.001 * Math.max(0, -eh);
    if (eh > 100) fRedox *= 0.8;
    factors.push({ name: 'f_redox 氧化还原', value: fRedox, note: eh < 0 ? '厌氧环境' : (eh > 100 ? '好氧 ×0.8' : '中性') });

    const T = num(v.ambient_temp);
    const fTemp = Math.exp(0.02 * (T - 20));
    factors.push({ name: 'f_temp 温度', value: fTemp, note: 'exp(0.02·(T−20))' });

    const grades = ['X52', 'X56', 'X60', 'X65', 'X70', 'X76', 'X80'];
    const fGrade = 1 + 0.03 * gradeIndex(v.steel_grade, grades);
    factors.push({ name: 'f_grade 钢级', value: fGrade, note: '1+0.03·idx（假设）' });

    const sr = num(v.residual_stress);
    const fRes = 1 + 0.001 * sr;
    factors.push({ name: 'f_residual 残余应力', value: fRes, note: '1+0.001·σr' });

    const barrier = { '3PE': 0.05, 'FBE': 0.08, 'asphalt': 0.3, 'coal_tar': 0.2, 'epoxy_coal_tar': 0.15, 'pe_tape': 0.12, 'mortar': 0.4, 'none': 1.0 };
    const thick = num(v.coating_thickness);
    const b = barrier[v.coating_type] !== undefined ? barrier[v.coating_type] : 0.2;
    const fCoat = Math.max(0.02, b * Math.exp(-0.001 * thick));
    factors.push({ name: 'f_coating 涂层屏障', value: fCoat, note: '屏障系数 ' + b + ' × exp(−0.001·厚度)，下限 0.02' });

    const cp = num(v.cp_potential);
    let fCp, cpNote;
    if (cp >= -1.1 && cp <= -0.85) { fCp = 0.1; cpNote = '处于保护区间'; }
    else if (cp > -0.85) { fCp = 0.1 + 2.0 * (cp + 0.85); cpNote = '欠保护，随电位上升而恶化'; }
    else { fCp = 0.1 + 1.5 * (-1.1 - cp); cpNote = '过保护，析氢加速'; }
    factors.push({ name: 'f_cp 阴极保护', value: fCp, note: cpNote });

    const I = num(v.stray_current);
    const d = num(v.interference_dist);
    let fStray = I < 120 ? 1 + 0.005 * I : 1.6 + 0.05 * (I - 120);
    fStray *= Math.exp(-d / 50);
    if (I === 0) fStray = 1;
    factors.push({ name: 'f_stray 杂散电流', value: fStray, note: I === 0 ? '无杂散电流干扰' : '×exp(−距离/50)' });

    const srb = num(v.srb_activity);
    const so4 = num(v.sulfate);
    const rh = num(v.humidity);
    let fSrb = 1 + 0.015 * log10(1 + srb);
    const srbNotes = [];
    if (so4 > 500) { fSrb *= 1.3; srbNotes.push('硫酸盐>500 ×1.3'); }
    if (eh < 0 && rh > 80) { fSrb *= 1.5; srbNotes.push('厌氧+高湿 ×1.5'); }
    factors.push({ name: 'f_srb 微生物', value: fSrb, note: srbNotes.length ? srbNotes.join('，') : '常规' });

    let rate = vBase;
    factors.forEach(function (f) { rate *= f.value; });
    const raw = rate;
    rate = clamp(rate, 0.001, 20);

    return {
      outputs: [{ key: 'corrosion_rate', name: '外腐蚀速率', value: rate, unit: 'mm/a', digits: 3 }],
      base: { name: 'V_base 土壤电阻率基线', value: vBase, note: '50 / ρ^0.8' },
      factors: factors,
      level: corrosionLevel(rate),
      derived: [
        { name: '基线速率 V_base', value: vBase.toFixed(3), unit: 'mm/a' },
        { name: '修正项乘积', value: (raw / vBase).toFixed(3), unit: '×' },
        { name: '截断前原始值', value: raw.toFixed(3), unit: 'mm/a', note: raw > 20 || raw < 0.001 ? '已截断至 [0.001, 20]' : '未触发截断' }
      ],
      implicit: ['年降雨量'],
      chart: { type: 'factors' }
    };
  }

  /* ---------------- 输氢断裂 ---------------- */
  function runHydrogenFracture(v) {
    const factors = [];
    const C_AIR = 1e-11, M_AIR = 2.5;

    const pH2 = num(v.h2_pp);
    let fPH2 = 1 + 2 * log10(1 + pH2 / 0.1);
    if (pH2 > 7.5) fPH2 *= 1.5;
    factors.push({ name: 'f_pH₂ 氢分压', value: fPH2, note: pH2 > 7.5 ? '超过临界氢分压 7.5 MPa ×1.5' : '未达临界压力' });

    const blend = num(v.h2_blend);
    const fBlend = 1 + 0.02 * blend;
    factors.push({ name: 'f_blend 掺氢比例', value: fBlend, note: '1+0.02·掺氢%' });

    const pH2S = num(v.h2s_pp);
    const fH2S = 1 + 5 * log10(1 + pH2S * 1000);
    factors.push({ name: 'f_H₂S 硫化氢', value: fH2S, note: '1+5·log₁₀(1+p·1000)' });

    const T = num(v.temperature);
    const fTemp = 1 + 0.005 * (20 - T);
    factors.push({ name: 'f_T 温度', value: fTemp, note: '1+0.005·(20−T)' });

    const ys = num(v.yield_strength);
    const fStr = 1 + 0.001 * (ys - 350);
    factors.push({ name: 'f_strength 屈服强度', value: fStr, note: ys > 350 ? '高强度钢氢陷阱密度更高' : '常规' });

    const microMap = { 'F-P': 1.0, 'B': 0.7, 'M': 1.3, 'AF': 0.75, 'PF': 1.1 };
    const fMicro = microMap[v.microstructure] || 1.0;
    factors.push({ name: 'f_micro 显微组织', value: fMicro, note: 'B=0.7, M=1.3, AF=0.75（马氏体最敏感）' });

    let C = C_AIR;
    factors.forEach(function (f) { C *= f.value; });

    const mFactors = [];
    const R = num(v.stress_ratio);
    mFactors.push({ name: 'f_R 应力比', value: 1 + 0.3 * R, note: '1+0.3·R' });
    const a = num(v.crack_depth);
    mFactors.push({ name: 'f_crack 裂纹深度', value: 1 + 0.01 * a, note: '1+0.01·a' });
    const t = num(v.wall_thickness);
    mFactors.push({ name: 'f_thick 壁厚', value: 1 + 0.002 * t, note: '1+0.002·t' });
    const sr = num(v.residual_stress);
    mFactors.push({ name: 'f_residual 残余应力', value: 1 + 0.0005 * sr, note: '1+0.0005·σr' });
    const P = num(v.operating_pressure);
    mFactors.push({ name: 'f_pressure 运行压力', value: 1 + 0.01 * P, note: '1+0.01·P' });

    let m = M_AIR;
    mFactors.forEach(function (f) { m *= f.value; });

    let intercept = -log10(C);
    let slope = m;
    const ph = num(v.ph);
    let phNote = 'pH ≥ 6，无酸性修正';
    if (ph < 6) { intercept *= 0.9; slope *= 1.1; phNote = 'pH<6 酸性产氢：截距×0.9，斜率×1.1'; }

    // 派生量
    const D = num(v.pipe_diameter);
    const ts = num(v.tensile_strength);
    const kic = num(v.kic);
    const sigmaHoop = P * D / (2 * t);
    const ratio = ys / ts;
    const aCrit = Math.pow(kic / (1.0 * sigmaHoop), 2) / Math.PI * 1000; // m → mm

    const level = slope > 4.5
      ? { label: '高风险', color: '#ef4444', desc: '裂纹扩展指数显著升高，氢脆敏感性高' }
      : (slope > 3.5 ? { label: '中风险', color: '#f59e0b', desc: '裂纹扩展速率中等，需定期检测' }
        : { label: '低风险', color: '#10b981', desc: '裂纹扩展速率较低' });

    return {
      outputs: [
        { key: 'intercept', name: '驱动力曲线截距', value: intercept, unit: '—', digits: 3, hint: '−log₁₀(C)' },
        { key: 'slope', name: '驱动力曲线斜率', value: slope, unit: '—', digits: 3, hint: 'Paris 指数 m' }
      ],
      base: { name: 'Paris 基线', value: C_AIR, note: 'C_air = 1e−11，m_air = 2.5' },
      factors: factors,
      factors2: { title: '斜率 m 修正项', items: mFactors },
      level: level,
      derived: [
        { name: '材料常数 C', value: C.toExponential(3), unit: '—' },
        { name: '环向应力 σ_hoop', value: sigmaHoop.toFixed(1), unit: 'MPa', note: 'p·D/(2t)' },
        { name: '屈强比', value: ratio.toFixed(3), unit: '—', note: ratio > 0.95 ? '偏高，塑性储备不足' : (ratio < 0.6 ? '偏低' : '正常范围 0.6–0.95') },
        { name: '临界裂纹深度 a_c', value: aCrit.toFixed(2), unit: 'mm', note: '由 K_IC 与环向应力反算（Y=1.0）' }
      ],
      phNote: phNote,
      implicit: [],
      chart: { type: 'paris', C: C, m: m }
    };
  }

  /* ---------------- 焊接断裂 ---------------- */
  function runWeldFracture(v) {
    const factors = [];
    const cvn = num(v.cvn);
    const jBase = 0.6 * cvn; // 假设：J_ic 基线与 CVN 线性相关

    const fWeld = 0.7;
    factors.push({ name: 'f_weld 焊缝系数', value: fWeld, note: '焊缝相对母材退化 0.7' });

    const hv = num(v.cghaz_hardness);
    const fHAZ = Math.exp(-0.003 * (hv - 250));
    factors.push({ name: 'f_HAZ 粗晶区硬度', value: fHAZ, note: 'exp(−0.003·(HV−250))' });

    const fIC = v.iccgaz === 'yes' ? 0.5 : 1.0;
    factors.push({ name: 'f_ICCGHAZ 临界粗晶区', value: fIC, note: v.iccgaz === 'yes' ? '存在 ×0.5' : '不存在' });

    const hd = num(v.diffusible_h);
    const fH = Math.max(1 - 0.05 * hd, 0.3);
    factors.push({ name: 'f_H 扩散氢', value: fH, note: 'max(1−0.05·扩散氢, 0.3)' });

    const match = num(v.strength_match);
    const fLow = match < 0.9 ? 0.8 + 0.2 * match : 1.0;
    factors.push({ name: 'f_lowmatch 强度匹配', value: fLow, note: match < 0.9 ? '低匹配退化' : '匹配充分' });

    const pre = num(v.preheat_temp);
    const fPre = 1 + 0.001 * pre;
    factors.push({ name: 'f_preheat 预热温度', value: fPre, note: '1+0.001·预热温度' });

    let intercept = jBase;
    factors.forEach(function (f) { intercept *= f.value; });

    // 斜率
    const TEARING_BASE = 40000; // 假设：使 dJ/dΔa 落在 10⁴–10⁵ kJ/m³ 量级
    const grain = num(v.grain_size);
    const fGrain = clamp(Math.pow(30 / grain, 0.25), 0.5, 1.6);
    const fMatch = match < 0.9 ? 0.8 + 0.2 * match : 1.0;
    const defLen = num(v.defect_length), defDepth = num(v.defect_depth);
    const fDefect = 1 / ((1 + 0.03 * defDepth) * (1 + 0.001 * defLen));
    const mis = num(v.misalignment);
    const fMis = 1 / (1 + 0.08 * mis);

    const slopeFactors = [
      { name: 'f_grain 晶粒尺寸', value: fGrain, note: '晶粒粗化降低撕裂阻力' },
      { name: 'f_match 强度匹配', value: fMatch, note: '匹配不足降低' },
      { name: 'f_defect 缺陷尺寸', value: fDefect, note: '缺陷增大约束' },
      { name: 'f_misalign 错边量', value: fMis, note: '错边增大约束' }
    ];
    let slope = TEARING_BASE * Math.sqrt(intercept);
    slopeFactors.forEach(function (f) { slope *= f.value; });

    // FAD 评定
    const P = num(v.operating_pressure);
    const t = num(v.wall_thickness);
    const sigmaHoop = P * 20; // D/(2t) = 20
    const a = defDepth, c = defLen / 2;
    const Q = 1 + 1.464 * Math.pow(a / Math.max(c, 1e-6), 1.65);
    const Kt = 1.1, Y = 1.0;
    const K = sigmaHoop * Kt * Math.sqrt(Math.PI * a / 1000 / Q) * Y; // a: mm → m
    const E = 207000, nu = 0.3;
    const J_MPa = intercept / 1000;
    const Kmat = Math.sqrt(E * J_MPa / (1 - nu * nu));
    const utilization = K / Kmat;

    const level = utilization >= 1
      ? { label: '不可接受', color: '#ef4444', desc: 'FAD 评定点落入失效区，需返修或降压运行' }
      : (utilization >= 0.8 ? { label: '临界', color: '#f59e0b', desc: '接近 FAD 失效曲线，建议复评' }
        : { label: '可接受', color: '#10b981', desc: 'FAD 评定点位于安全区' });

    return {
      outputs: [
        { key: 'intercept', name: 'J-R 曲线截距 J_ic', value: intercept, unit: 'kJ/m²', digits: 2, hint: '起裂韧性' },
        { key: 'slope', name: 'J-R 曲线斜率 dJ/dΔa', value: slope, unit: 'kJ/m³', digits: 1, hint: '撕裂阻力' }
      ],
      base: { name: 'J_ic 基线', value: jBase, note: '0.6 × CVN（假设）' },
      factors: factors,
      factors2: { title: '斜率 dJ/dΔa 修正项', items: slopeFactors },
      level: level,
      derived: [
        { name: '环向应力 σ_hoop', value: sigmaHoop.toFixed(1), unit: 'MPa', note: 'p·D/(2t) = p×20' },
        { name: '应力强度因子 K', value: K.toFixed(1), unit: 'MPa√m', note: 'σ·Kt·√(πa/Q)·Y' },
        { name: '断裂韧性 K_mat', value: Kmat.toFixed(1), unit: 'MPa√m', note: '由 J_ic 换算' },
        { name: 'FAD 利用率 K/K_mat', value: utilization.toFixed(3), unit: '—', note: utilization >= 1 ? '超出失效评定曲线' : '位于安全区' }
      ],
      implicit: ['热输入', '焊接方法'],
      chart: { type: 'jr', intercept: intercept, slope: slope, utilization: utilization }
    };
  }

  const RUNNERS = {
    internal_corrosion: runInternalCorrosion,
    external_corrosion: runExternalCorrosion,
    hydrogen_fracture: runHydrogenFracture,
    weld_fracture: runWeldFracture
  };

  function run(agentId, values) {
    const fn = RUNNERS[agentId];
    if (!fn) throw new Error('未知的智能体: ' + agentId);
    const res = fn(values);
    res.agentId = agentId;
    res.agentName = AGENTS[agentId].name;
    res.mechanism = AGENTS[agentId].mechanism;
    return res;
  }

  /* ---------------- 展示元数据（对接后端原始 step/done 时使用） ----------------
   * 后端只透传原始字段（key、level 字符串、数值），中文名/单位/小数位/等级颜色
   * 统一复用本文件与 agents.js 中已有的映射表，不在后端做翻译。
   */
  const OUTPUT_META = {
    internal_corrosion: {
      corrosion_rate: { name: '内腐蚀速率', unit: 'mm/a', digits: 3 }
    },
    external_corrosion: {
      corrosion_rate: { name: '外腐蚀速率', unit: 'mm/a', digits: 3 }
    },
    hydrogen_fracture: {
      intercept: { name: '驱动力曲线截距', unit: '—', digits: 3, hint: '−log₁₀(C)' },
      slope: { name: '驱动力曲线斜率', unit: '—', digits: 3, hint: 'Paris 指数 m' }
    },
    weld_fracture: {
      intercept: { name: 'J-R 曲线截距 J_ic', unit: 'kJ/m²', digits: 2, hint: '起裂韧性' },
      slope: { name: 'J-R 曲线斜率 dJ/dΔa', unit: 'kJ/m³', digits: 1, hint: '撕裂阻力' }
    }
  };

  const DERIVED_META = {
    base_rate: { name: '基线速率 V_base', unit: 'mm/a' },
    factor_product: { name: '修正项乘积', unit: '×' },
    raw_rate: { name: '截断前原始值', unit: 'mm/a' },
    C: { name: '材料常数 C', unit: '—' },
    sigma_hoop: { name: '环向应力 σ_hoop', unit: 'MPa' },
    yield_ratio: { name: '屈强比', unit: '—' },
    a_crit: { name: '临界裂纹深度 a_c', unit: 'mm' },
    K: { name: '应力强度因子 K', unit: 'MPa√m' },
    K_mat: { name: '断裂韧性 K_mat', unit: 'MPa√m' },
    utilization: { name: 'FAD 利用率 K/K_mat', unit: '—' }
  };

  const FACTOR_NAMES = {
    internal_corrosion: {
      f_T: 'f_T 温度（FeCO₃ 膜保护）', f_H2S: 'f_H₂S 硫化氢', f_velocity: 'f_velocity 流速',
      f_flowregime: 'f_flowregime 流型', f_sand: 'f_sand 冲蚀', f_watercut: 'f_watercut 含水率',
      f_Cr: 'f_Cr 富 Cr 膜', f_grade: 'f_grade 钢级', f_micro: 'f_micro 显微组织',
      f_weld: 'f_weld 焊接接头', f_MIC: 'f_MIC 微生物', f_Cl: 'f_Cl 氯离子',
      f_O2: 'f_O₂ 氧含量', f_pH: 'f_pH 酸碱度'
    },
    external_corrosion: {
      f_pH: 'f_pH 土壤酸碱度', f_moisture: 'f_moisture 含水率', f_Cl: 'f_Cl 土壤氯离子',
      f_redox: 'f_redox 氧化还原', f_temp: 'f_temp 温度', f_grade: 'f_grade 钢级',
      f_residual: 'f_residual 残余应力', f_coating: 'f_coating 涂层屏障', f_cp: 'f_cp 阴极保护',
      f_stray: 'f_stray 杂散电流', f_srb: 'f_srb 微生物'
    }
  };

  const LEVELS = {
    internal_corrosion: [
      { label: '轻微', color: '#10b981', desc: '腐蚀速率 < 0.1 mm/a，常规监测即可' },
      { label: '中等', color: '#f59e0b', desc: '腐蚀速率 0.1–1 mm/a，建议加强在线监测' },
      { label: '严重', color: '#f97316', desc: '腐蚀速率 1–10 mm/a，需评估剩余寿命并干预' },
      { label: '极严重', color: '#ef4444', desc: '腐蚀速率 > 10 mm/a，应立即采取控制措施' }
    ],
    external_corrosion: [
      { label: '轻微', color: '#10b981', desc: '腐蚀速率 < 0.1 mm/a，常规监测即可' },
      { label: '中等', color: '#f59e0b', desc: '腐蚀速率 0.1–1 mm/a，建议加强在线监测' },
      { label: '严重', color: '#f97316', desc: '腐蚀速率 1–10 mm/a，需评估剩余寿命并干预' },
      { label: '极严重', color: '#ef4444', desc: '腐蚀速率 > 10 mm/a，应立即采取控制措施' }
    ],
    hydrogen_fracture: [
      { label: '低风险', color: '#10b981', desc: '裂纹扩展速率较低' },
      { label: '中风险', color: '#f59e0b', desc: '裂纹扩展速率中等，需定期检测' },
      { label: '高风险', color: '#ef4444', desc: '裂纹扩展指数显著升高，氢脆敏感性高' }
    ],
    weld_fracture: [
      { label: '可接受', color: '#10b981', desc: 'FAD 评定点位于安全区' },
      { label: '临界', color: '#f59e0b', desc: '接近 FAD 失效曲线，建议复评' },
      { label: '不可接受', color: '#ef4444', desc: 'FAD 评定点落入失效区，需返修或降压运行' }
    ]
  };

  function levelInfo(agentId, payload) {
    const list = LEVELS[agentId] || [];
    const label = payload && payload.level;
    const byLabel = list.filter(function (x) { return x.label === label; })[0];
    if (byLabel) return byLabel;
    if (agentId === 'internal_corrosion' || agentId === 'external_corrosion') {
      const out = payload && payload.outputs && payload.outputs[0];
      if (out && typeof out.value === 'number') return corrosionLevel(out.value);
    }
    return { label: label || '—', color: '#9aa3b2', desc: '' };
  }

  // 把后端 step.payload 原始结果对象转换为原型 resultHtml 所需结构
  function resultView(agentId, payload) {
    const agent = AGENTS[agentId];
    const meta = OUTPUT_META[agentId] || {};
    const chart = payload.chart || { type: 'factors' };
    const factors = (chart.factors || []).map(function (f) {
      const names = FACTOR_NAMES[agentId] || {};
      return {
        name: typeof f.key === 'string' && f.name ? f.name : (names[f.key] || f.key),
        value: f.value
      };
    });
    return {
      agentId: agentId,
      agentName: agent ? agent.name : agentId,
      mechanism: agent ? agent.mechanism : '',
      outputs: (payload.outputs || []).map(function (o) {
        const m = meta[o.key] || { name: o.key, unit: '—' };
        return { key: o.key, name: m.name, value: o.value, unit: m.unit, digits: m.digits, hint: m.hint };
      }),
      level: levelInfo(agentId, payload),
      derived: (payload.derived || []).map(function (d) {
        const m = DERIVED_META[d.key] || { name: d.key, unit: '—' };
        return { key: d.key, name: m.name, value: d.value, unit: m.unit };
      }),
      implicit: payload.implicit || [],
      factors: factors,
      chart: chart
    };
  }

  global.PipelineModels = {
    run: run,
    resultView: resultView,
    levelInfo: levelInfo,
    OUTPUT_META: OUTPUT_META,
    DERIVED_META: DERIVED_META,
    FACTOR_NAMES: FACTOR_NAMES,
    LEVELS: LEVELS
  };
})(window);
