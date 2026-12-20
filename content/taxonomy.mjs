// 科目と分野。分野の key は問題ID の頭とは別で、変えない（学習記録が参照する）
export const FIELDS = [
  { key: 'dc', subject: '回路理論', name: '直流回路', pre: 'DC' },
  { key: 'ac', subject: '回路理論', name: '交流回路', pre: 'AC' },
  { key: 'tr', subject: '回路理論', name: '過渡現象', pre: 'TR' },
  { key: 'di', subject: '電子回路', name: 'ダイオード回路', pre: 'DI' },
  { key: 'bj', subject: '電子回路', name: 'トランジスタ回路', pre: 'BJ' },
  { key: 'op', subject: '電子回路', name: 'オペアンプ回路', pre: 'OP' },
  { key: 'lg', subject: 'デジタル回路', name: '組み合わせ回路', pre: 'LG' },
  { key: 'sq', subject: 'デジタル回路', name: '順序回路', pre: 'SQ' },
  { key: 'sm', subject: '半導体', name: '半導体の物理', pre: 'SM' },
  { key: 'dv', subject: '半導体', name: '半導体デバイス', pre: 'DV' },
  { key: 'em', subject: '電磁気', name: '電磁気学', pre: 'EM' },
  { key: 'sc', subject: '信号・制御', name: '信号処理と制御', pre: 'SC' },
  { key: 'pw', subject: '電力・機器', name: '電力と電気機器', pre: 'PW' },
];
