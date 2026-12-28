export function isHostedMode() {
  return process.env.RIGOUR_DEPLOYMENT_MODE === "hosted";
}
