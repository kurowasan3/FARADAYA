// 問題セット。items の順に出す
export const COLLECTIONS = [
  { id: 'col-kiso', title: '基礎ひとまわり', description: '全分野の基礎と、最初の標準問題。苦手な分野を見つける最初の一周に。', level: 0, items: ['DC-001', 'DC-002', 'AC-001', 'TR-001', 'DI-001', 'BJ-001', 'OP-001', 'LG-001', 'SQ-001', 'SM-001', 'SM-003', 'DV-001', 'EM-001', 'SC-001', 'PW-001'] },
  { id: 'col-sim', title: '回路を動かして確かめる', description: '解いたあとに、その回路を実験室で動かせる問題。計算と波形を見比べよう。', level: 1, items: ['DC-001', 'DC-003', 'DC-005', 'AC-002', 'AC-003', 'TR-001', 'TR-002', 'TR-004', 'TR-006', 'DI-006', 'BJ-002', 'BJ-008', 'OP-003', 'OP-005', 'OP-006'] },
  { id: 'col-amp', title: '増幅回路を読む', description: '動作点 → 小信号 → 帰還の順に、トランジスタとオペアンプを一気に。', level: 2, items: ['BJ-001', 'BJ-002', 'BJ-004', 'BJ-005', 'BJ-006', 'BJ-007', 'BJ-008', 'OP-001', 'OP-009', 'OP-005'] },
  { id: 'col-device', title: 'バンドからデバイスへ', description: 'キャリア密度から pn 接合・MOS・トランジスタまで。', level: 2, items: ['SM-001', 'SM-002', 'SM-004', 'SM-006', 'DV-001', 'DV-002', 'DV-003', 'DV-005', 'DV-004', 'DI-002', 'DV-008'] },
  { id: 'col-second', title: '2次の応答をひとつの目で', description: 'RLC 回路・共振・制御系。同じ式が別の顔で出てくる。', level: 2, items: ['TR-006', 'TR-007', 'AC-003', 'AC-009', 'SC-004', 'SC-005', 'SC-009'] },
  { id: 'col-inshi', title: '院試に向けて', description: '設定を読み解き、場合分けや極限の確認までする問題。', level: 3, items: ['DC-009', 'AC-008', 'AC-010', 'TR-008', 'DI-005', 'BJ-009', 'BJ-010', 'OP-007', 'OP-008', 'LG-009', 'SQ-006', 'SQ-008', 'SM-009', 'DV-006', 'DV-007', 'EM-007', 'EM-008', 'SC-010', 'PW-007', 'PW-009'] },
];
