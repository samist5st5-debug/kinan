 function vaultForm(seed={}){
  const categories=[['password','vaultPasswords'],['payment','vaultPayment'],['contact','vaultContact'],['address','vaultAddress'],['travel','vaultTravel']];
  const field=(name,label,type='text',value='',hint='')=>'<label class="kx-vault-field" data-vault-category-field="'+name+'"><span>'+tr(label)+'</span><input name="'+name+'" type="'+type+'" value="'+esc(value||'')+'" maxlength="512"'+(hint?' placeholder="'+tr(hint)+'"':'')+'></label>';
  return '<form id="vaultForm" class="kx-vault-form"><h3>'+tr(seed.id?'vaultEdit':'vaultAdd')+'</h3>'
   +'<label class="kx-select"><span>'+tr('vaultCategory')+'</span><select name="category" id="vaultCategory">'+categories.map(([id,label])=>'<option value="'+id+'" '+(seed.category===id?'selected':'')+'>'+tr(label)+'</option>').join('')+'</select></label>'
   +field('title','vaultName','text',seed.title)+field('origin','vaultWebsite','url',seed.origin)+field('username','vaultUsername','text',seed.username)+field('password','vaultPassword','password',seed.password,seed.id?'vaultKeepPassword':'')
   +field('cardholder','vaultCardholder','text',seed.cardholder)+field('cardNumber','vaultCardNumber','text',seed.cardNumber)+field('expiry','vaultExpiry','text',seed.expiry)
   +field('fullName','vaultFullName','text',seed.fullName)+field('firstName','vaultFirstName','text',seed.firstName)+field('lastName','vaultLastName','text',seed.lastName)
   +field('email','vaultEmail','email',seed.email)+field('phone','vaultPhone','tel',seed.phone)+field('organization','vaultOrganization','text',seed.organization)
   +field('address','vaultAddressLine','text',seed.address)+field('address2','vaultAddressLine2','text',seed.address2)+field('city','vaultCity','text',seed.city)
   +field('region','vaultRegion','text',seed.region)+field('postalCode','vaultPostalCode','text',seed.postalCode)+field('country','vaultCountry','text',seed.country)
   +field('passportNumber','vaultPassportNumber','text',seed.passportNumber)+field('frequentFlyer','vaultFrequentFlyer','text',seed.frequentFlyer)+field('notes','vaultNotes','text',seed.notes)
   +'<input type="hidden" name="id" value="'+esc(seed.id||'')+'"><div class="modalactions"><button type="submit" class="primary">'+tr('save')+'</button><button type="button" data-close-dialog>'+tr('cancel')+'</button></div></form>';
 }
 function refreshVaultFields(){
  const category=$('vaultCategory')?.value||'password';
  const map={password:['title','origin','username','password','notes'],payment:['title','cardholder','cardNumber','expiry','notes'],contact:['title','fullName','firstName','lastName','email','phone','organization','notes'],address:['title','fullName','address','address2','city','region','postalCode','country','notes'],travel:['title','fullName','passportNumber','frequentFlyer','country','notes']};
  const shown=new Set(map[category]||map.password);
  document.querySelectorAll('[data-vault-category-field]').forEach(row=>{row.hidden=!shown.has(row.dataset.vaultCategoryField)});
 }
