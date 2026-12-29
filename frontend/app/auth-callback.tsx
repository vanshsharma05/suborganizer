import { Redirect } from 'expo-router';

/**
 * Where Google sends the browser back to. The sign-in itself is finished by
 * whoever opened that browser, so this only has to get out of the way.
 */
export default function AuthCallback() {
  return <Redirect href="/" />;
}
