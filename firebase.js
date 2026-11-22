import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.2.0/firebase-app.js';
import { collection, getDocs, getFirestore, orderBy, query, where } from 'https://www.gstatic.com/firebasejs/11.2.0/firebase-firestore.js';

const app = initializeApp({
  apiKey: 'AIzaSyDrc3DLn2JEPTeSKDcqHfW1W8DPv7ULljk',
  authDomain: 'cfo-rcc.firebaseapp.com',
  projectId: 'cfo-rcc',
  storageBucket: 'cfo-rcc.firebasestorage.app',
  messagingSenderId: '24971821973',
  appId: '1:24971821973:web:4f9c82f534f05d068f2c9c',
});
const attendances = collection(getFirestore(app), 'classAttendances');

async function readAttendances(...constraints) {
  const snapshot = await getDocs(query(attendances, ...constraints));
  return snapshot.docs.map((document) => ({ ...document.data(), documentId: document.id }));
}

export function loadDay({ start, end }) {
  return readAttendances(where('classDate', '>=', start), where('classDate', '<', end), orderBy('classDate'));
}

export function loadStudentHistory(studentKey) {
  return readAttendances(where('studentKey', '==', studentKey));
}

export async function loadHistories(records, before, getStudentKey) {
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
