import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { LoginScreen } from './LoginScreen';

const mockLogin = jest.fn();
const mockRegister = jest.fn();
const mockLoginAsDemo = jest.fn();

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    login: mockLogin,
    register: mockRegister,
    loginAsDemo: mockLoginAsDemo,
    isLoading: false,
  }),
}));

describe('LoginScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLogin.mockResolvedValue({ success: true });
    mockRegister.mockResolvedValue({ success: true });
  });

  it('renders brand header, Hebrew subtitle, login/register tabs, and demo entry button', async () => {
    const screen = await render(<LoginScreen />);

    expect(screen.getByText('טְעָמִים')).toBeTruthy();
    expect(screen.getByText('לימוד טעמי המקרא במסורת יהדות מרוקו')).toBeTruthy();
    expect(screen.getByText('התחברות')).toBeTruthy();
    expect(screen.getByText('הרשמה')).toBeTruthy();
    expect(screen.getByTestId('login-demo-button')).toBeTruthy();
  });

  it('switches to registration mode to reveal display name field and validates empty submission', async () => {
    const screen = await render(<LoginScreen />);

    expect(screen.queryByTestId('login-display-name-input')).toBeNull();

    await fireEvent.press(screen.getByText('הרשמה'));
    expect(screen.getByTestId('login-display-name-input')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('login-submit-button'));
    expect(screen.getByTestId('login-error-banner')).toBeTruthy();
    expect(screen.getByText('נא להזין שם מלא')).toBeTruthy();
    expect(mockRegister).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId('login-display-name-input'), 'אליאב עטיה');
    await fireEvent.press(screen.getByTestId('login-submit-button'));

    await waitFor(() => {
      expect(mockRegister).toHaveBeenCalledWith('david@taamim.app', '123456', 'אליאב עטיה');
    });
  });

  it('triggers loginAsDemo when quick demo button is pressed', async () => {
    const screen = await render(<LoginScreen />);

    await fireEvent.press(screen.getByTestId('login-demo-button'));
    expect(mockLoginAsDemo).toHaveBeenCalledTimes(1);
  });
});
