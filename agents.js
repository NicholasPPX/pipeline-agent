/* 四个预测智能体的参数定义
 * 依据《数据与AI驱动的管道服役安全智能预测模块工程化进展》pipeline-arch-v45
 * 输入维度：内腐蚀 19 / 外腐蚀 17 / 输氢断裂 16 / 焊接断裂 14
 */
(function (global) {
  'use strict';

  // 钢级枚举
  const GRADE_7 = ['X52', 'X56', 'X60', 'X65', 'X70', 'X76', 'X80'];
  const GRADE_9 = ['X52', 'X56', 'X60', 'X65', 'X70', 'X76', 'X80', 'X90', 'X100'];

  // 显微组织
  const MICRO = [
    { value: 'F-P', label: 'F-P 铁素体-珠光体', syn: ['铁素体-珠光体', '铁素体珠光体', 'F-P', 'FP'] },
    { value: 'B', label: 'B 贝氏体', syn: ['贝氏体', 'B'] },
    { value: 'M', label: 'M 马氏体', syn: ['马氏体', 'M'] },
    { value: 'AF', label: 'AF 针状铁素体', syn: ['针状铁素体', 'AF'] },
    { value: 'PF', label: 'PF 多边形铁素体', syn: ['多边形铁素体', 'PF'] }
  ];

  const AGENTS = {
    internal_corrosion: {
      id: 'internal_corrosion',
      name: '内腐蚀智能体',
      short: '内腐蚀',
      modelName: 'internal_corrosion',
      io: '19 → 1',
      outputName: '腐蚀速率',
      outputUnit: 'mm/a',
      mechanism: 'De Waard-Milliams + FeCO₃/FeS 膜修正',
      color: '#3b82f6',
      icon: 'droplet',
      description: '面向管输介质引起的内壁腐蚀，预测年腐蚀速率。',
      keywords: {
        strong: ['内腐蚀', '内部腐蚀', '管内腐蚀', '内壁腐蚀', '内腐蚀速率'],
        medium: ['CO2', 'CO₂', '二氧化碳', '碳酸', '含水率', '含砂', '流型', '流速', 'SRB', 'IOB',
          '微生物腐蚀', 'MIC', '氯离子', 'Cl-', 'Cl⁻', '管内', '输送介质', '介质温度', '水含量', '碳源'],
        weak: ['腐蚀速率', '腐蚀', '温度', '压力', 'pH', '钢级', '管线', '管道']
      },
      groups: ['环境', '材料', '流体', '微生物'],
      params: [
        { key: 'temperature', name: '温度', symbol: 'T', unit: '℃', type: 'number', range: [5, 150], group: '环境',
          aliases: ['温度', '介质温度', '运行温度', 'temperature'], unitAliases: ['℃', '°C', '°c', 'C', 'c', '摄氏度', '度'],
          example: 65, desc: '截断正态 N(50,25)，FeCO₃ 膜保护与温度强相关' },
        { key: 'total_pressure', name: '总压力', symbol: 'P', unit: 'MPa', type: 'number', range: [0.1, 25], group: '环境',
          aliases: ['总压力', '系统压力', '管道压力', '操作压力'], unitAliases: ['MPa', 'mpa', '兆帕'],
          example: 8, desc: '对数正态分布 [0.1–25]' },
        { key: 'co2_pp', name: 'CO₂ 分压', symbol: 'p_CO₂', unit: 'MPa', type: 'number', range: [0.001, 5], group: '环境',
          aliases: ['CO₂分压', 'CO2分压', '二氧化碳分压', 'pCO2', 'p_CO2', 'CO₂', 'CO2', '二氧化碳'],
          unitAliases: ['MPa', 'mpa', '兆帕'], example: 0.5, desc: '对数正态 [0.001–5]，主导 De Waard 基线速率' },
        { key: 'h2s_pp', name: 'H₂S 分压', symbol: 'p_H₂S', unit: 'MPa', type: 'number', range: [0, 1], group: '环境',
          aliases: ['H₂S分压', 'H2S分压', '硫化氢分压', 'pH2S', 'p_H2S', 'H₂S', 'H2S', '硫化氢'],
          unitAliases: ['MPa', 'mpa', '兆帕'], example: 0.02, desc: '>0.001 MPa 时触发 FeS 膜修正 ×0.8' },
        { key: 'ph', name: 'pH', symbol: 'pH', unit: '—', type: 'number', range: [3, 9], group: '环境',
          aliases: ['pH值', 'pH', 'ph值', 'ph', '酸碱度'], unitAliases: [], example: 5.5, desc: '截断正态 N(5.5,1.5)' },
        { key: 'chloride', name: 'Cl⁻ 浓度', symbol: 'Cl⁻', unit: 'mg/L', type: 'number', range: [10, 200000], group: '环境',
          aliases: ['氯离子浓度', 'Cl⁻浓度', 'Cl-浓度', '氯离子', 'Cl⁻', 'Cl-', '氯含量'],
          unitAliases: ['mg/L', 'mg/l', '毫克每升', 'ppm'], example: 12000, desc: '对数正态 [10–2×10⁵]' },
        { key: 'water_content', name: '水含量', symbol: 'W', unit: 'ppm', type: 'number', range: [1, 500000], group: '环境',
          aliases: ['水含量', '含水量', '水相含量'], unitAliases: ['ppm', 'PPM'], example: 8000, desc: '对数正态 [1–5×10⁵]' },
        { key: 'oxygen', name: 'O₂ 含量', symbol: 'O₂', unit: 'ppm', type: 'number', range: [0, 1000], group: '环境',
          aliases: ['O₂含量', 'O2含量', '氧含量', '溶解氧', 'O₂', 'O2'], unitAliases: ['ppm', 'PPM'], example: 20, desc: '对数正态 [0–1000]' },

        { key: 'steel_grade', name: '钢级', symbol: 'Grade', unit: '—', type: 'enum', options: GRADE_7, group: '材料',
          aliases: ['钢级', '管线钢级', '管材', '材质', '钢号'], example: 'X70', desc: 'X52–X80 共 7 类' },
        { key: 'microstructure', name: '显微组织', symbol: 'Micro', unit: '—', type: 'enum', options: MICRO, group: '材料',
          aliases: ['显微组织', '金相组织', '组织', '微观组织'], example: 'F-P', desc: 'F-P / B / M / AF / PF 共 5 类' },
        { key: 'cr_content', name: 'Cr 含量', symbol: 'Cr', unit: 'wt%', type: 'number', range: [0, 6], group: '材料',
          aliases: ['Cr含量', '铬含量', 'Cr', '铬'], unitAliases: ['wt%', 'WT%', '%', '质量分数'], example: 0.3, desc: '富 Cr 膜修正 exp(−0.3·Cr)' },
        { key: 'weld_joint', name: '焊接接头', symbol: 'Joint', unit: '—', type: 'enum', group: '材料',
          options: [
            { value: 'seamless', label: '无缝', syn: ['无缝', '无缝管'] },
            { value: 'girth', label: '环焊缝', syn: ['环焊缝', '环焊'] },
            { value: 'spiral', label: '螺旋焊缝', syn: ['螺旋焊缝', '螺旋焊'] },
            { value: 'longitudinal', label: '直缝焊缝', syn: ['直缝焊缝', '直缝焊', '纵焊缝'] }
          ],
          aliases: ['焊接接头', '接头形式', '接头类型', '焊缝形式', '接头'], example: 'seamless', desc: '4 类接头系数' },

        { key: 'flow_velocity', name: '流速', symbol: 'v', unit: 'm/s', type: 'number', range: [0.1, 8], group: '流体',
          aliases: ['流速', '介质流速', '气体流速', '液体流速'], unitAliases: ['m/s', '米每秒', 'M/S'], example: 1.5, desc: '>3 m/s 触发膜破坏 ×1.3' },
        { key: 'flow_regime', name: '流型', symbol: 'Regime', unit: '—', type: 'enum', group: '流体',
          options: [
            { value: 'stratified', label: '分层', syn: ['分层', '层流分层'] },
            { value: 'wavy', label: '波状', syn: ['波状'] },
            { value: 'slug', label: '段塞', syn: ['段塞', '段塞流'] },
            { value: 'annular', label: '环状', syn: ['环状', '环状流'] },
            { value: 'bubbly', label: '泡状', syn: ['泡状', '泡状流'] }
          ],
          aliases: ['流型', '流动形态', '流态'], example: 'stratified', desc: '分层1.0 / 波状1.3 / 段塞2.2 / 环状1.7 / 泡状1.2' },
        { key: 'sand_content', name: '含砂率', symbol: 'Sand', unit: 'wt%', type: 'number', range: [0, 5], group: '流体',
          aliases: ['含砂率', '含砂量', '砂含量', '固相含量'], unitAliases: ['wt%', 'WT%', '%'], example: 0.2, desc: '冲蚀修正 1+2.0·含砂率' },
        { key: 'water_cut', name: '含水率', symbol: 'WC', unit: '%', type: 'number', range: [0, 100], group: '流体',
          aliases: ['含水率', '含水', '水含率'], unitAliases: ['%', '％', 'percent'], example: 40, desc: '临界含水率 30%' },

        { key: 'srb', name: 'SRB 数量', symbol: 'SRB', unit: 'cells/mL', type: 'number', range: [0, 1e8], group: '微生物',
          aliases: ['SRB数量', 'SRB菌数', 'SRB', '硫酸盐还原菌'], unitAliases: ['cells/mL', 'cells/ml', '个/mL', '个每毫升'],
          example: 1000, desc: '对数正态 [0–10⁸]' },
        { key: 'iob', name: 'IOB 数量', symbol: 'IOB', unit: 'cells/mL', type: 'number', range: [0, 1e8], group: '微生物',
          aliases: ['IOB数量', 'IOB菌数', 'IOB', '铁细菌'], unitAliases: ['cells/mL', 'cells/ml', '个/mL', '个每毫升'],
          example: 100, desc: '对数正态 [0–10⁸]' },
        { key: 'carbon_source', name: '碳源浓度', symbol: 'C', unit: 'mg/L', type: 'number', range: [0, 5000], group: '微生物',
          aliases: ['碳源浓度', '碳源', '有机碳'], unitAliases: ['mg/L', 'mg/l', '毫克每升'], example: 500, desc: '对数正态 [0–5000]' }
      ]
    },

    external_corrosion: {
      id: 'external_corrosion',
      name: '外腐蚀智能体',
      short: '外腐蚀',
      modelName: 'external_corrosion',
      io: '17 → 1',
      outputName: '腐蚀速率',
      outputUnit: 'mm/a',
      mechanism: '土壤电阻率模型 + 涂层/CP/MIC 修正',
      color: '#10b981',
      icon: 'layers',
      description: '面向埋地管道外壁土壤腐蚀与防护体系评估。',
      keywords: {
        strong: ['外腐蚀', '外部腐蚀', '土壤腐蚀', '埋地腐蚀', '外壁腐蚀'],
        medium: ['土壤', '涂层', '阴极保护', 'CP电位', 'CP', '杂散电流', '电阻率', '氧化还原', '降雨', '湿度',
          '3PE', 'FBE', '沥青', '煤焦油', '埋地', '干扰源', '硫酸盐'],
        weak: ['腐蚀速率', '腐蚀', '钢级', '温度', '防护']
      },
      groups: ['土壤', '气候', '材料', '防护', '干扰', '微生物'],
      params: [
        { key: 'soil_resistivity', name: '土壤电阻率', symbol: 'ρ', unit: 'Ω·m', type: 'number', range: [1, 5000], group: '土壤',
          aliases: ['土壤电阻率', '电阻率'], unitAliases: ['Ω·m', 'Ω.m', '欧姆米', 'Ωm', 'ohm.m'], example: 30, desc: '对数正态 N(3.5,1.0)，决定基线速率 50/ρ^0.8' },
        { key: 'soil_ph', name: '土壤 pH', symbol: 'pH', unit: '—', type: 'number', range: [3.5, 10], group: '土壤',
          aliases: ['土壤pH值', '土壤pH', '土壤ph', '土壤酸碱度'], unitAliases: [], example: 6.5, desc: '酸性 <6 加速，碱性 >8 减缓' },
        { key: 'soil_moisture', name: '土壤含水率', symbol: 'W', unit: '%', type: 'number', range: [1, 60], group: '土壤',
          aliases: ['土壤含水率', '土壤湿度', '含水率'], unitAliases: ['%', '％'], example: 20, desc: '0.3+0.7·min(含水率/30,1)' },
        { key: 'soil_chloride', name: '土壤 Cl⁻', symbol: 'Cl⁻', unit: 'mg/kg', type: 'number', range: [1, 50000], group: '土壤',
          aliases: ['土壤氯离子', '土壤Cl⁻', '土壤Cl-', '土壤氯含量', '氯离子'], unitAliases: ['mg/kg', '毫克每千克'], example: 500, desc: '1+0.002·√Cl' },
        { key: 'sulfate', name: '硫酸盐', symbol: 'SO₄²⁻', unit: 'mg/kg', type: 'number', range: [1, 20000], group: '土壤',
          aliases: ['硫酸盐含量', '硫酸盐', '硫酸根'], unitAliases: ['mg/kg', '毫克每千克'], example: 400, desc: '>500 mg/kg 时 SRB 修正 ×1.3' },
        { key: 'redox', name: '氧化还原电位', symbol: 'Eh', unit: 'mV', type: 'number', range: [-300, 400], group: '土壤',
          aliases: ['氧化还原电位', '氧化还原', 'redox', 'Eh'], unitAliases: ['mV', 'mv', '毫伏'], example: 50, desc: '负值加速，>100 mV 再 ×0.8' },

        { key: 'ambient_temp', name: '环境温度', symbol: 'T', unit: '℃', type: 'number', range: [-10, 45], group: '气候',
          aliases: ['环境温度', '气温', '土壤温度', '温度'], unitAliases: ['℃', '°C', '°c', 'C', 'c', '摄氏度', '度'], example: 15, desc: 'Arrhenius 型修正 exp(0.02·(T−20))' },
        { key: 'humidity', name: '相对湿度', symbol: 'RH', unit: '%', type: 'number', range: [10, 100], group: '气候',
          aliases: ['相对湿度', '空气湿度', '湿度'], unitAliases: ['%', '％'], example: 60, desc: '厌氧 + 高湿(>80%) 时 ×1.5' },
        { key: 'rainfall', name: '年降雨量', symbol: 'R', unit: 'mm', type: 'number', range: [50, 3000], group: '气候',
          aliases: ['年降雨量', '降雨量', '降水量'], unitAliases: ['mm', '毫米'], example: 800, desc: '对数正态 [50–3000]' },

        { key: 'steel_grade', name: '钢级', symbol: 'Grade', unit: '—', type: 'enum', options: GRADE_7, group: '材料',
          aliases: ['钢级', '管线钢级', '管材', '材质', '钢号'], example: 'X70', desc: 'X52–X80 共 7 类' },
        { key: 'residual_stress', name: '残余应力', symbol: 'σr', unit: 'MPa', type: 'number', range: [0, 500], group: '材料',
          aliases: ['残余应力', '剩余应力'], unitAliases: ['MPa', 'mpa', '兆帕'], example: 100, desc: '1+0.001·残余应力' },

        { key: 'coating_type', name: '涂层类型', symbol: 'Coating', unit: '—', type: 'enum', group: '防护',
          options: [
            { value: '3PE', label: '3PE 三层聚乙烯', syn: ['3PE', '三层聚乙烯'] },
            { value: 'FBE', label: 'FBE 熔结环氧', syn: ['FBE', '熔结环氧'] },
            { value: 'asphalt', label: '沥青', syn: ['沥青'] },
            { value: 'coal_tar', label: '煤焦油', syn: ['煤焦油'] },
            { value: 'epoxy_coal_tar', label: '环氧煤沥青', syn: ['环氧煤沥青'] },
            { value: 'pe_tape', label: '聚乙烯胶带', syn: ['聚乙烯胶带', 'PE胶带'] },
            { value: 'mortar', label: '水泥砂浆', syn: ['水泥砂浆'] },
            { value: 'none', label: '无涂层', syn: ['无涂层', '裸管'] }
          ],
          aliases: ['涂层类型', '防腐层', '涂层', '外防腐层'], example: '3PE', desc: '屏障系数：3PE=0.05, FBE=0.08, 沥青=0.3 …' },
        { key: 'coating_thickness', name: '涂层厚度', symbol: 'δ', unit: 'μm', type: 'number', range: [100, 1500], group: '防护',
          aliases: ['涂层厚度', '防腐层厚度', '膜厚'], unitAliases: ['μm', 'um', '微米', 'micron'], example: 500, desc: 'exp(−0.001·厚度)，下限 0.02' },
        { key: 'cp_potential', name: 'CP 电位', symbol: 'E_CP', unit: 'V', type: 'number', range: [-1.5, -0.5], group: '防护',
          aliases: ['CP电位', '阴极保护电位', '保护电位', '管地电位'], unitAliases: ['V', 'v', '伏'], example: -0.95, desc: '保护区间 −1.1~−0.85 V' },

        { key: 'stray_current', name: '杂散电流密度', symbol: 'I', unit: 'A/m²', type: 'number', range: [0, 500], group: '干扰',
          aliases: ['杂散电流密度', '杂散电流', '干扰电流'], unitAliases: ['A/m²', 'A/m2', '安每平方米'], example: 0, desc: '70% 样本为 0；≥120 A/m² 显著加速' },
        { key: 'interference_dist', name: '干扰源距离', symbol: 'd', unit: 'm', type: 'number', range: [1, 500], group: '干扰',
          aliases: ['干扰源距离', '干扰距离', '距离干扰源'], unitAliases: ['m', '米'], example: 100, desc: '×exp(−距离/50)' },

        { key: 'srb_activity', name: 'SRB 活性', symbol: 'SRB', unit: 'cells/g', type: 'number', range: [0, 1e8], group: '微生物',
          aliases: ['SRB活性', 'SRB数量', 'SRB', '硫酸盐还原菌'], unitAliases: ['cells/g', '个/g', '个每克'], example: 500, desc: '1+0.015·log₁₀(1+SRB)' }
      ]
    },

    hydrogen_fracture: {
      id: 'hydrogen_fracture',
      name: '输氢断裂智能体',
      short: '输氢断裂',
      modelName: 'hydrogen_fracture',
      io: '16 → 2',
      outputName: '驱动力曲线 截距 / 斜率',
      outputUnit: '— / —',
      mechanism: 'Paris 律 + 氢脆 (HELP/HESIV) 修正',
      color: '#8b5cf6',
      icon: 'zap',
      description: '面向含氢介质管道的裂纹扩展驱动力曲线预测。',
      keywords: {
        strong: ['输氢', '氢脆', '氢致开裂', '氢断裂', '掺氢', '氢环境断裂'],
        medium: ['氢分压', '断裂韧性', 'KIC', '裂纹扩展', 'Paris', '帕里斯', '驱动力曲线', '应力比', '屈服强度',
          '抗拉强度', '裂纹深度', '氢陷阱', 'HELP', 'HESIV'],
        weak: ['断裂', '裂纹', '壁厚', '管径', '钢级', '温度']
      },
      groups: ['材料', '环境', '力学', '几何'],
      params: [
        { key: 'steel_grade', name: '钢级', symbol: 'Grade', unit: '—', type: 'enum', options: GRADE_9, group: '材料',
          aliases: ['钢级', '管线钢级', '管材', '材质', '钢号'], example: 'X70', desc: 'X52–X100 共 9 类' },
        { key: 'yield_strength', name: '屈服强度', symbol: 'σy', unit: 'MPa', type: 'number', range: [359, 689], group: '材料',
          aliases: ['屈服强度', '屈服'], unitAliases: ['MPa', 'mpa', '兆帕'], example: 485, desc: '>350 MPa 氢陷阱密度更高' },
        { key: 'tensile_strength', name: '抗拉强度', symbol: 'σb', unit: 'MPa', type: 'number', range: [400, 950], group: '材料',
          aliases: ['抗拉强度', '拉伸强度', '强度极限'], unitAliases: ['MPa', 'mpa', '兆帕'], example: 600, desc: '屈强比 0.6–0.95' },
        { key: 'kic', name: '断裂韧性', symbol: 'K_IC', unit: 'MPa√m', type: 'number', range: [55, 200], group: '材料',
          aliases: ['断裂韧性', 'KIC', 'K_IC', '断裂韧度'], unitAliases: ['MPa√m', 'MPa·m^0.5', 'MPa√M', 'MPa·√m'], example: 80, desc: '截断正态 N(80,25)' },
        { key: 'microstructure', name: '显微组织', symbol: 'Micro', unit: '—', type: 'enum', options: MICRO, group: '材料',
          aliases: ['显微组织', '金相组织', '组织', '微观组织'], example: 'F-P', desc: 'B=0.7, M=1.3, AF=0.75（马氏体最敏感）' },

        { key: 'h2_pp', name: '氢分压', symbol: 'p_H₂', unit: 'MPa', type: 'number', range: [0.01, 30], group: '环境',
          aliases: ['氢分压', 'H₂分压', 'H2分压', 'pH2', 'p_H2'], unitAliases: ['MPa', 'mpa', '兆帕'], example: 5, desc: '>7.5 MPa 进入临界加速区 ×1.5' },
        { key: 'temperature', name: '温度', symbol: 'T', unit: '℃', type: 'number', range: [-20, 80], group: '环境',
          aliases: ['温度', '介质温度', '运行温度', '环境温度'], unitAliases: ['℃', '°C', '°c', 'C', 'c', '摄氏度', '度'], example: 20, desc: '1+0.005·(20−T)' },
        { key: 'h2s_pp', name: 'H₂S 分压', symbol: 'p_H₂S', unit: 'MPa', type: 'number', range: [0, 1], group: '环境',
          aliases: ['H₂S分压', 'H2S分压', '硫化氢分压', 'pH2S', 'p_H2S', 'H₂S', 'H2S', '硫化氢'],
          unitAliases: ['MPa', 'mpa', '兆帕'], example: 0, desc: '1+5·log₁₀(1+p·1000)' },
        { key: 'h2_blend', name: '掺氢比例', symbol: 'Blend', unit: '%', type: 'number', range: [0, 100], group: '环境',
          aliases: ['掺氢比例', '掺氢比', '掺氢量', '氢掺比', '掺氢'], unitAliases: ['%', '％'], example: 20, desc: '1+0.02·掺氢%' },
        { key: 'ph', name: 'pH', symbol: 'pH', unit: '—', type: 'number', range: [3, 9], group: '环境',
          aliases: ['pH值', 'pH', 'ph值', 'ph', '酸碱度'], unitAliases: [], example: 6.5, desc: 'pH<6：截距×0.9，斜率×1.1' },

        { key: 'operating_pressure', name: '运行压力', symbol: 'P', unit: 'MPa', type: 'number', range: [1, 15], group: '力学',
          aliases: ['运行压力', '工作压力', '管道压力', '内压', '压力'], unitAliases: ['MPa', 'mpa', '兆帕'], example: 8, desc: '1+0.01·运行压力' },
        { key: 'stress_ratio', name: '应力比', symbol: 'R', unit: '—', type: 'number', range: [0.1, 0.9], group: '力学',
          aliases: ['应力比', 'R比', '载荷比', '应力循环比'], unitAliases: [], example: 0.5, desc: '1+0.3·R' },
        { key: 'residual_stress', name: '残余应力', symbol: 'σr', unit: 'MPa', type: 'number', range: [0, 400], group: '力学',
          aliases: ['残余应力', '剩余应力', '焊接残余应力'], unitAliases: ['MPa', 'mpa', '兆帕'], example: 120, desc: '1+0.0005·残余应力' },
        { key: 'crack_depth', name: '裂纹深度', symbol: 'a', unit: 'mm', type: 'number', range: [0.5, 50], group: '力学',
          aliases: ['裂纹深度', '裂纹尺寸', '缺陷深度', '裂纹长度'], unitAliases: ['mm', '毫米'], example: 5, desc: '1+0.01·裂纹深' },

        { key: 'pipe_diameter', name: '管径', symbol: 'D', unit: 'mm', type: 'number', range: [219, 1219], group: '几何',
          aliases: ['管径', '管道直径', '外径', '直径'], unitAliases: ['mm', '毫米'], example: 1016, desc: '标准管径 219–1219' },
        { key: 'wall_thickness', name: '壁厚', symbol: 't', unit: 'mm', type: 'number', range: [6, 40], group: '几何',
          aliases: ['壁厚', '管壁厚度', '管道壁厚'], unitAliases: ['mm', '毫米'], example: 14.6, desc: '1+0.002·壁厚' }
      ]
    },

    weld_fracture: {
      id: 'weld_fracture',
      name: '焊接断裂智能体',
      short: '焊接断裂',
      modelName: 'weld_fracture',
      io: '14 → 2',
      outputName: 'J-R 曲线 截距 / 斜率',
      outputUnit: 'kJ/m² / kJ/m³',
      mechanism: 'BS 7910 FAD + 概率断裂力学 + 冷裂纹',
      color: '#f59e0b',
      icon: 'flame',
      description: '面向焊缝及热影响区的 J-R 阻力曲线与 FAD 评定。',
      keywords: {
        strong: ['焊接断裂', '焊缝断裂', '焊接接头断裂', '冷裂纹', 'J-R', 'JR曲线', 'FAD', '焊接接头评定'],
        medium: ['焊接', '焊缝', '热输入', '预热', 'HAZ', 'CGHAZ', 'ICCGHAZ', '热影响区', '扩散氢', '错边', '错边量',
          '缺陷', '焊材', '强度匹配', 'SMAW', 'GTAW', 'GMAW', 'SAW', 'FCAW', '焊接方法', '晶粒', '硬度', 'CVN'],
        weak: ['断裂', '壁厚', '运行压力', '钢级', '韧性']
      },
      groups: ['焊接工艺', '焊材匹配', 'HAZ', '氢', '几何载荷'],
      params: [
        { key: 'heat_input', name: '热输入', symbol: 'Q', unit: 'kJ/cm', type: 'number', range: [0.5, 5], group: '焊接工艺',
          aliases: ['热输入', '线能量', '焊接热输入'], unitAliases: ['kJ/cm', 'kJ/cm', '千焦每厘米'], example: 1.5, desc: '截断正态 N(1.5,0.8)' },
        { key: 'welding_method', name: '焊接方法', symbol: 'Method', unit: '—', type: 'enum', group: '焊接工艺',
          options: [
            { value: 'SMAW', label: 'SMAW 手工电弧焊', syn: ['SMAW', '手工电弧焊', '手弧焊'] },
            { value: 'GTAW', label: 'GTAW 钨极氩弧焊', syn: ['GTAW', '钨极氩弧焊', 'TIG'] },
            { value: 'GMAW', label: 'GMAW 熔化极气保焊', syn: ['GMAW', '熔化极气保焊', 'MIG', 'MAG'] },
            { value: 'SAW', label: 'SAW 埋弧焊', syn: ['SAW', '埋弧焊'] },
            { value: 'FCAW', label: 'FCAW 药芯焊丝电弧焊', syn: ['FCAW', '药芯焊丝电弧焊', '药芯焊'] }
          ],
          aliases: ['焊接方法', '焊接工艺', '焊接方式'], example: 'GMAW', desc: 'SMAW/GTAW/GMAW/SAW/FCAW 共 5 类' },
        { key: 'preheat_temp', name: '预热温度', symbol: 'T0', unit: '℃', type: 'number', range: [20, 250], group: '焊接工艺',
          aliases: ['预热温度', '预热', '焊前预热'], unitAliases: ['℃', '°C', '°c', 'C', 'c', '摄氏度', '度'], example: 100, desc: '1+0.001·预热温度' },

        { key: 'strength_match', name: '强度匹配比', symbol: 'M', unit: '—', type: 'number', range: [0.7, 1.3], group: '焊材匹配',
          aliases: ['强度匹配比', '强度匹配', '匹配比', '焊材匹配'], unitAliases: [], example: 1.0, desc: '<0.9 触发低匹配退化' },
        { key: 'cvn', name: '焊缝韧性 CVN', symbol: 'CVN', unit: 'J', type: 'number', range: [10, 300], group: '焊材匹配',
          aliases: ['焊缝韧性', 'CVN', '冲击功', '夏比冲击功'], unitAliases: ['J', 'j', '焦耳'], example: 80, desc: '对数正态 [10–300]，决定 J_ic 基线' },

        { key: 'cghaz_hardness', name: 'CGHAZ 硬度', symbol: 'HV', unit: 'HV', type: 'number', range: [180, 450], group: 'HAZ',
          aliases: ['CGHAZ硬度', '粗晶区硬度', '热影响区硬度', 'HAZ硬度', '硬度'],
          unitAliases: ['HV', 'hv', '维氏硬度'], example: 280, desc: 'exp(−0.003·(HV−250))' },
        { key: 'grain_size', name: '晶粒尺寸', symbol: 'd', unit: 'μm', type: 'number', range: [5, 100], group: 'HAZ',
          aliases: ['晶粒尺寸', '晶粒度', '晶粒大小'], unitAliases: ['μm', 'um', '微米'], example: 30, desc: '晶粒粗化降低撕裂阻力' },
        { key: 'iccgaz', name: 'ICCGHAZ', symbol: 'ICCGHAZ', unit: '—', type: 'enum', group: 'HAZ',
          options: [
            { value: 'yes', label: '存在', syn: ['存在', '有', '是', 'yes', 'YES'] },
            { value: 'no', label: '不存在', syn: ['不存在', '无', '否', 'no', 'NO'] }
          ],
          aliases: ['ICCGHAZ', '临界粗晶热影响区', '临界粗晶区', 'ICCGHAZ存在'], example: 'no', desc: '存在时 ×0.5' },

        { key: 'diffusible_h', name: '扩散氢', symbol: 'Hd', unit: 'mL/100g', type: 'number', range: [0.1, 20], group: '氢',
          aliases: ['扩散氢', '扩散氢含量', '氢含量'], unitAliases: ['mL/100g', 'ml/100g', '毫升每百克'], example: 3, desc: 'max(1−0.05·扩散氢, 0.3)' },

        { key: 'wall_thickness', name: '壁厚', symbol: 't', unit: 'mm', type: 'number', range: [4, 40], group: '几何载荷',
          aliases: ['壁厚', '管壁厚度', '管道壁厚'], unitAliases: ['mm', '毫米'], example: 12, desc: '薄壁管环向应力 σ=p·D/(2t)' },
        { key: 'operating_pressure', name: '运行压力', symbol: 'P', unit: 'MPa', type: 'number', range: [1, 25], group: '几何载荷',
          aliases: ['运行压力', '工作压力', '管道压力', '内压', '压力'], unitAliases: ['MPa', 'mpa', '兆帕'], example: 8, desc: '截断正态 N(8,4)' },
        { key: 'defect_length', name: '缺陷长度', symbol: '2c', unit: 'mm', type: 'number', range: [1, 500], group: '几何载荷',
          aliases: ['缺陷长度', '裂纹长度', '缺陷长'], unitAliases: ['mm', '毫米'], example: 30, desc: 'Newman-Raju 表面裂纹近似' },
        { key: 'defect_depth', name: '缺陷深度', symbol: 'a', unit: 'mm', type: 'number', range: [0.1, 30], group: '几何载荷',
          aliases: ['缺陷深度', '裂纹深度', '缺陷深'], unitAliases: ['mm', '毫米'], example: 3, desc: 'K = σ·Kt·√(πa/Q)·Y' },
        { key: 'misalignment', name: '错边量', symbol: 'e', unit: 'mm', type: 'number', range: [0, 10], group: '几何载荷',
          aliases: ['错边量', '错边', '对口错边'], unitAliases: ['mm', '毫米'], example: 1, desc: '错边增大约束' }
      ]
    }
  };

  // 共享参数（在多个智能体中出现），意图打分时权重降低
  const SHARED_KEYS = ['steel_grade', 'temperature', 'wall_thickness', 'operating_pressure',
    'residual_stress', 'ph', 'h2s_pp', 'microstructure'];

  function isShared(key) {
    return SHARED_KEYS.indexOf(key) !== -1;
  }

  global.PipelineAgents = {
    AGENTS: AGENTS,
    ORDER: ['internal_corrosion', 'external_corrosion', 'hydrogen_fracture', 'weld_fracture'],
    isShared: isShared
  };
})(window);
