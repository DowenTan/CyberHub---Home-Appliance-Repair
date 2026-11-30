export default function LoadingScreen() {
  return (
    <div role="status" style={{ minHeight: '100vh', display: 'grid', placeContent: 'center', justifyItems: 'center', gap: 12 }}>
      <img src="/image/MainLogo.png" alt="CyberHub" width="100" />
      <span>Loading workspace...</span>
    </div>
  );
}
