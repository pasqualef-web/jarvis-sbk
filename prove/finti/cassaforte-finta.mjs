// Una cassaforte finta per le prove (lib/cassaforte.mjs): cifra con un XOR e base64, senza lanciare programmi. Non
// protegge niente: serve a vedere che nel file non resta nessun segreto in chiaro e che il pannello lo riapre.
// Conta quante volte cifra e decifra, e si può rompere a comando.

const CHIAVE = Buffer.from('chiave-finta-delle-prove');

const xor = (b) => Buffer.from(b.map((x, i) => x ^ CHIAVE[i % CHIAVE.length]));

export function cassaforteFinta() {
  const conti = { cifra: 0, decifra: 0 };
  const stato = { rotta: false, nonApre: false };
  return {
    nome: 'finta',
    conti,
    stato,
    cifra(testo) {
      conti.cifra += 1;
      if (stato.rotta) throw new Error('guasto della cassaforte');
      return `finta1:${xor(Buffer.from(testo, 'utf8')).toString('base64')}`;
    },
    decifra(sigillo) {
      conti.decifra += 1;
      if (stato.rotta || stato.nonApre || !sigillo.startsWith('finta1:')) throw new Error('non si apre');
      return xor(Buffer.from(sigillo.slice('finta1:'.length), 'base64')).toString('utf8');
    },
  };
}
