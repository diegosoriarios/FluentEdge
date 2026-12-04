import { Platform } from 'react-native';

export const colors = {
  bg: '#FFF7F0',
  card: '#FFFFFF',
  surface2: '#FFF0E6',
  border: '#F0E2D6',
  borderBright: '#E6D3C3',
  text: '#2B2440',
  textMuted: '#6F667C',
  subdued: '#A69BB0',
  primary: '#E5484D',
  primaryDark: '#C93B40',
  primarySoft: '#FFE4E1',
  violet: '#8B5CF6',
  teal: '#14B8A6',
  tealSoft: '#D9F7F2',
  sun: '#FBBF24',
  sunSoft: '#FEF3C7',
  lavender: '#A78BFA',
  lavenderSoft: '#EDE9FE',
  streak: '#F59E0B',
  streakSoft: '#FEF3C7',
  success: '#12A594',
  successSoft: '#D9F5F0',
  danger: '#E5484D',
  dangerSoft: '#FFE3E0',
  inverse: '#2B2440',
  onAccent: '#FFFFFF',
  terminal: '#231F33',
  inputBorder: '#E7DCD2',
  glass: 'rgba(255, 255, 255, 0.72)',
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
};

export const radius = {
  sm: 12,
  md: 20,
  lg: 28,
};

const fontFamily = (name: string): string | undefined =>
  Platform.OS === 'ios' ? undefined : name;

export const fonts = {
  regular: fontFamily('PlusJakartaSans-Regular'),
  medium: fontFamily('PlusJakartaSans-Medium'),
  semibold: fontFamily('PlusJakartaSans-SemiBold'),
  bold: fontFamily('PlusJakartaSans-Bold'),
  extrabold: fontFamily('PlusJakartaSans-ExtraBold'),
};
