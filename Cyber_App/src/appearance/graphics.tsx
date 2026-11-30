import { Path as NativePath, type PathProps } from 'react-native-svg'
import { useAppearance } from './AppearanceProvider'
import { legacyColor } from './tokens'
export { default } from 'react-native-svg'
export * from 'react-native-svg'
export function Path(props: PathProps) { const { tokens } = useAppearance(); return <NativePath {...props} stroke={legacyColor(props.stroke, tokens)} fill={props.fill === 'none' ? 'none' : legacyColor(props.fill, tokens)} /> }
