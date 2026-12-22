export function passwordStrength(value:string) {
 if(!value)return 0;
 return Number(value.length>=8)+Number(value.length>=12)+Number(/[a-z]/.test(value)&&/[A-Z]/.test(value))+Number(/\d/.test(value)&&/[^a-zA-Z0-9]/.test(value));
}
