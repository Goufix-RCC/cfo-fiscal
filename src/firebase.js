const config = {
  apiKey: 'AIzaSyDrc3DLn2JEPTeSKDcqHfW1W8DPv7ULljk',
  authDomain: 'cfo-rcc.firebaseapp.com',
  projectId: 'cfo-rcc',
  storageBucket: 'cfo-rcc.firebasestorage.app',
  messagingSenderId: '24971821973',
  appId: '1:24971821973:web:4f9c82f534f05d068f2c9c',
};

let attendanceReader;

function getAttendanceReader() {
  attendanceReader ??= Promise.all([
    import('https://www.gstatic.com/firebasejs/11.2.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/11.2.0/firebase-firestore.js'),
  ]).then(([{ initializeApp }, { collection, getDocs, getFirestore, orderBy, query, where }]) => {
    const attendances = collection(getFirestore(initializeApp(config, 'cfo-fiscal')), 'classAttendances');
    async function readAttendances(...constraints) {
      const snapshot = await getDocs(query(attendances, ...constraints));
      return snapshot.docs.map((document) => ({ ...document.data(), documentId: document.id }));
    }
    return { readAttendances, where, orderBy };
  }).catch((error) => {
    attendanceReader = undefined;
    throw error;
  });
  return attendanceReader;
}

export async function loadDay({ start, end }) {
  const { readAttendances, where, orderBy } = await getAttendanceReader();
  return readAttendances(where('classDate', '>=', start), where('classDate', '<', end), orderBy('classDate'));
}

export async function loadStudentHistory(studentKey) {
  const { readAttendances, where } = await getAttendanceReader();
  return readAttendances(where('studentKey', '==', studentKey));
}

export async function loadHistories(records, before, getStudentKey) {
  const { readAttendances, where, orderBy } = await getAttendanceReader();
  const studentKeys = [...new Set(records.map(getStudentKey).filter(Boolean))];
  const histories = new Map();
  const batchSize = 8;

  for (let offset = 0; offset < studentKeys.length; offset += batchSize) {
    await Promise.all(studentKeys.slice(offset, offset + batchSize).map(async (studentKey) => {
      try {
        const history = await readAttendances(
          where('studentKey', '==', studentKey),
          where('classDate', '<', before),
          orderBy('classDate', 'desc'),
        );
        histories.set(studentKey, history);
      } catch (error) {
        console.error('Erro ao consultar histórico no Firestore', error);
        histories.set(studentKey, null);
      }
    }));
  }

  return histories;
}
