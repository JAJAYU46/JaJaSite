import home from './home.json';
// Confirm timeline dates before publication. Empty links render disabled controls.
export const portfolio = {
  name: 'Chia-Jung Yu',
  github: 'https://github.com/JAJAYU46',
  linkedin: '',
  resume: '', // Local path under public/, e.g. assets/resume/<your actual filename>.pdf
  email: '',
  homeProjectCount: 6,
};
export const categories = [
  { id: 'robotics', title: 'Robotics & Autonomous Systems', description: 'Perception, planning, and the software that connects them.' },
  { id: 'software', title: 'Software, AI & Data', description: 'Software systems, applied intelligence, and data.' },
  { id: 'embedded', title: 'Embedded & Hardware Engineering', description: 'Where code meets circuits and physical systems.' },
];
export const timeline = home.timeline.filter(item => item.visible);
export function sortProjects(a: {data: {order: number}}, b: {data: {order: number}}) {
  return a.data.order - b.data.order;
}
// Only the Projects listing uses this priority; homepage ordering stays independent.
export function sortFlagshipProjects(a: {data: {order: number; flagship?: boolean}}, b: {data: {order: number; flagship?: boolean}}) {
  return Number(!!b.data.flagship) - Number(!!a.data.flagship) || sortProjects(a, b);
}
