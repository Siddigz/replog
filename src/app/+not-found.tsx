import { Redirect } from 'expo-router';

/** For a `replog://` address that does not exist. */
export default function NotFound() {
  return <Redirect href="/" />;
}
