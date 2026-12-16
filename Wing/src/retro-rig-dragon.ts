// SPDX-License-Identifier: Apache-2.0
// Original side-view artwork. The layers share one coordinate system and overlap at the joints.
// Only these bundled paths are drawn as SVG. Model output never reaches the SVG decoder.
const head = `<defs>
<linearGradient id="ixFlameCrown" x1=".48" y1="0" x2=".15" y2=".9"><stop stop-color="#fff5bb"/><stop offset=".29" stop-color="#ffd97b"/><stop offset=".67" stop-color="#ee8842"/><stop offset="1" stop-color="#9d392d"/></linearGradient>
<linearGradient id="ixFlamePlate" x1=".3" y1="0" x2=".6" y2="1"><stop stop-color="#ff9558"/><stop offset=".29" stop-color="#e84430"/><stop offset=".67" stop-color="#ba2334"/><stop offset="1" stop-color="#721c38"/></linearGradient>
<linearGradient id="ixFlameScale" x1="0" y1="0" x2=".85" y2=".93"><stop stop-color="#fb6339"/><stop offset=".55" stop-color="#c92832"/><stop offset="1" stop-color="#661c3a"/></linearGradient>
<linearGradient id="ixFlameIvory" x1="0" y1="0" x2=".4" y2="1"><stop stop-color="#ffa077"/><stop offset=".47" stop-color="#fff5de"/><stop offset="1" stop-color="#ffffff"/></linearGradient>
<radialGradient id="ixFlameIris" cx=".53" cy=".75" r=".8"><stop stop-color="#fffbae"/><stop offset=".52" stop-color="#ffb40e"/><stop offset=".9" stop-color="#ff6424"/><stop offset="1" stop-color="#ae1c30"/></radialGradient>
</defs>
<g stroke="#31172d" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
<path fill="url(#ixFlameCrown)" d="M770 194Q760 171 708 161Q667 153 650 118Q692 143 727 143Q778 145 789 200Z"/>
<path stroke="none" fill="#a44434" d="M672 136Q691 149 722 151Q758 151 774 181L741 164L757 177Q705 166 672 136Z"/>
<path fill="url(#ixFlamePlate)" d="M724 198L671 162L687 185Q648 172 613 180Q643 198 648 213L586 202Q603 227 652 247L607 260Q641 277 675 270L635 304Q678 307 720 284L745 230Z"/>
<path fill="#741b38" stroke="none" d="M622 184L684 205L700 232L651 217L682 240L606 216L648 238L675 250L621 261L680 259L700 246L649 298L703 274L725 222L680 185L698 210Z"/>
<path fill="none" stroke="#ff9155" stroke-width="2.7" d="M635 185L660 201M600 209L672 231M631 260L679 250M656 294L692 267"/>
<path fill="url(#ixFlameCrown)" stroke-width="2.8" d="M678 216Q641 208 606 194Q626 222 664 228L693 236Z"/>
<path fill="#da3e30" d="M668 245Q669 212 698 200L731 171Q753 158 782 183L800 176L804 192Q818 198 825 220Q838 225 855 218Q871 206 884 218Q909 229 901 253L897 266L886 256Q878 253 868 258L846 268L815 270L790 278L772 288Q750 306 716 302L729 293Q702 299 676 290L690 278Q669 272 668 245Z"/>
<path fill="#801934" stroke="none" d="M677 235L739 200L773 216L784 239L810 222L835 238L813 253L827 254L798 271Q774 278 769 285Q743 305 715 298L729 290Q706 297 686 289L699 277Z"/>
<path fill="url(#ixFlameCrown)" d="M718 211Q693 204 675 196C638 178 607 161 587 115Q618 141 659 147Q698 151 727 171L749 194L741 212Z"/>
<path fill="#ba5534" stroke="none" d="M598 130Q651 173 694 170Q716 171 739 192L707 179L727 203Q697 184 683 188Q616 162 598 130Z"/>
<path fill="#fff6bf" stroke="none" d="M598 127Q629 149 667 151L706 164L667 156L677 164Q634 154 598 127Z"/>
<path fill="none" stroke="#81213a" stroke-width="2.1" d="M631 146Q627 152 629 161M653 151Q647 162 650 175M676 156Q667 170 673 187M696 162Q687 181 696 197M716 172Q704 188 714 206"/>
<path fill="none" stroke="#ffce71" stroke-width="1.9" d="M680 157L676 169M701 164L696 178M721 176L716 189"/>
<path fill="url(#ixFlamePlate)" d="M747 191Q720 162 697 159L713 179L675 167Q694 196 725 207L706 209Q744 228 778 202L797 214L808 203L774 170Q751 162 739 151L748 177L722 163Z"/>
<path fill="#ff8951" stroke="none" d="M688 174L715 185L703 184L721 201Z M708 165L731 180L715 176Z M748 166L779 185L764 181L784 196L754 187Z"/>
<path fill="#801934" stroke-width="2.6" d="M717 204L701 191L729 202Q750 200 775 188Q776 214 740 219L705 209Z"/>
<path fill="url(#ixFlameCrown)" stroke-width="2.8" d="M747 213Q689 204 649 192Q672 221 716 229L695 235Q727 238 747 222Z"/>
<path fill="#c05832" stroke="none" d="M670 203L730 219L716 224Q691 219 670 203Z"/>
<path fill="url(#ixFlameCrown)" stroke-width="3.3" d="M827 231L846 209Q852 205 860 187Q865 214 852 228Z"/>
<path fill="url(#ixFlameCrown)" stroke-width="3.5" d="M848 230Q872 216 879 181Q890 205 876 226L863 234Z"/>
<path stroke="none" fill="#b93732" d="M878 198L878 213L872 219L862 222Z M857 203L853 220L843 221Z"/>
<path fill="url(#ixFlameIvory)" stroke-width="2.8" d="M772 267L790 265Q784 280 785 285Q776 280 772 267Z M793 267L809 261Q805 270 806 282Q796 275 793 267Z M812 263L824 262L820 276Z M828 258L840 259L835 273Z M843 255L867 249Q852 264 858 283Q845 275 843 255Z M870 252L885 251Q877 260 880 269Q871 263 870 252Z"/>
<path fill="url(#ixFlamePlate)" stroke-width="3.2" d="M792 217L813 214Q829 230 848 219L854 223Q880 207 897 229Q905 241 901 253L897 266L885 255Q879 250 867 255L857 257L846 262L829 266Q814 271 805 269Q784 268 764 278Q773 254 788 254L798 247L785 236Z"/>
<path fill="#ff8951" stroke="none" d="M799 227L820 226L836 234L853 229L860 231Q852 239 831 240L816 235L811 248L804 238Z M858 225Q880 212 894 230L880 224Z"/>
<path fill="#a12033" stroke="none" d="M804 247Q835 238 860 241L835 250L864 245L851 255Q810 268 789 260Z"/>
<path fill="none" stroke="#ffae5e" stroke-width="2.5" d="M800 262Q822 264 851 254M885 248L894 253"/>
<path fill="#35162c" stroke-width="2" d="M865 240Q871 226 885 232Q889 242 872 243Z"/>
<path fill="#fc6734" stroke="none" d="M871 241L883 234Q883 241 871 241Z"/>
<path stroke="none" fill="#ffdb78" d="M864 238Q868 226 885 227Q868 230 864 238Z M892 233Q901 238 897 249L893 245Z"/>
<path fill="url(#ixFlameScale)" stroke-width="2.1" d="M823 230L839 228L835 235L829 237Z M840 226L855 224L850 232L845 233Z"/>
<path fill="#47142a" stroke-width="3" d="M731 220Q751 205 774 211Q794 216 810 238L802 237L805 243Q784 241 757 239L748 231Z"/>
<path fill="url(#ixFlameIris)" stroke-width="2.6" d="M749 217Q772 213 798 235Q771 244 757 230Z"/>
<path fill="#2e1626" stroke="none" d="M777 220Q787 228 781 238Q774 235 777 220Z"/>
<path fill="#fffac5" stroke="none" d="M759 224Q765 234 779 236Q765 239 759 224Z"/>
<circle fill="#fff" stroke="none" cx="774" cy="226" r="3.4"/>
<circle fill="#ffefa4" stroke="none" cx="786" cy="232" r="1.65"/>
<path fill="url(#ixFlamePlate)" stroke-width="3" d="M718 187L760 196L778 193L810 229L790 223Q768 212 752 214L736 209L748 207L729 201Z"/>
<path fill="#ff9550" stroke="none" d="M732 193L770 201L783 214L761 205L765 203L744 201Z"/>
<path stroke="none" fill="#ffde89" d="M743 197L765 201L776 208L763 204Z M785 199Q799 202 806 216L796 211Z"/>
<path fill="#ae2334" stroke-width="2.3" d="M759 245L769 242L783 245L768 251Z M781 250L795 245L789 255L781 256Z M800 253L814 246L810 255L799 258Z"/>
<path fill="url(#ixFlameCrown)" stroke-width="3" d="M720 256Q702 284 664 310Q706 307 727 287L712 309Q752 303 765 274Z"/>
<path fill="url(#ixFlamePlate)" stroke-width="3.7" d="M769 258Q755 236 729 229Q685 237 648 228Q660 246 704 251L651 270Q682 276 701 268L678 290Q713 295 748 280L773 268Z"/>
<path fill="#801934" stroke="none" d="M664 236L712 241L734 234L720 244L750 246L728 250L703 248Z M709 258L738 254L721 264L747 259L718 280L689 287L711 271L707 278L722 267L688 267Z"/>
<path fill="none" stroke="#ff8951" stroke-width="3" d="M676 238Q697 242 722 234M687 262L721 251L741 252M719 277L737 267"/>
<path fill="url(#ixFlameCrown)" stroke-width="2.8" d="M719 223Q741 214 755 234L769 246L747 241L733 233Z"/>
<path fill="#ffbc61" stroke="#7d1c38" stroke-width="1.6" d="M710 228L726 225L735 230L721 234Z M699 250L714 244L727 247L710 253Z M724 261L734 254L744 255L735 261Z M757 253L763 250L771 254L764 257Z"/>
<path fill="none" stroke="#31172d" stroke-width="4" d="M750 259Q762 263 763 274Q776 262 796 268"/>
<path fill="none" stroke="#ff9751" stroke-width="2.4" d="M738 274L754 266M766 266L786 263"/>
</g>`;
const jaw = `<defs>
<linearGradient id="ixFlameJaw" x1="0" y1="0" x2="0.3" y2="1"><stop stop-color="#ff8951"/><stop offset=".46" stop-color="#ffbe62"/><stop offset="1" stop-color="#b74332"/></linearGradient>
</defs>
<g stroke="#31172d" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
<path fill="url(#ixFlameJaw)" d="M737 252Q745 244 766 249L791 263Q819 270 847 265L892 253Q899 258 896 266L890 278Q885 287 871 290L852 295Q848 303 834 303L818 305Q794 306 782 301L757 306Q738 307 730 286Z"/>
<path fill="#801934" d="M743 254Q779 244 808 264Q848 274 892 257L885 271Q877 278 848 278Q801 278 769 292L738 279Z"/>
<path fill="#d93b52" stroke-width="1.8" d="M759 283Q771 268 802 273Q814 277 844 274L825 280L772 293Z"/>
<path fill="#ff9e84" stroke="none" d="M776 277Q788 273 803 278L778 281Z"/>
<path stroke-width="2.5" fill="#fff3ce" d="M786 283L785 270Q791 273 794 282M807 282L810 269L816 279M830 277L833 266L838 276M852 275Q859 267 861 255Q868 263 865 275M877 271L884 258L885 267"/>
<path fill="#bf3e33" d="M743 274Q753 268 770 276L790 281L817 275L846 274Q878 276 892 264L888 274Q875 283 842 282Q813 282 799 288L775 297L749 294Z"/>
<path fill="#85203a" stroke="none" d="M770 277L793 284L775 297L755 296L745 278Z"/>
<path fill="#ffcb76" stroke-width="2.6" d="M770 289Q789 303 806 300Q828 300 853 287Q828 307 816 313L819 307Q805 317 790 323L794 312Q776 318 759 315Q772 306 770 289Z"/>
<path fill="#f88342" stroke="none" d="M770 311L778 299Q786 304 803 303L780 305L782 308L799 305L789 310L790 307Z"/>
<path stroke="#802638" stroke-width="1.8" fill="none" d="M806 288L818 298M825 285L837 293M843 284L854 290M859 283L867 287"/>
<path stroke="#ffe6a0" stroke-width="2.6" fill="none" d="M803 291L796 294Q805 299 812 297M831 288L835 288M869 283L879 280"/>
</g>`;

const wing = `<defs>
  <linearGradient id="forgeNWm" gradientUnits="userSpaceOnUse" x1="330" y1="91" x2="239" y2="305">
    <stop stop-color="#571736"/><stop offset=".23" stop-color="#9e1b34"/><stop offset=".53" stop-color="#de3528"/><stop offset=".81" stop-color="#ff7230"/><stop offset="1" stop-color="#ffd274"/>
  </linearGradient>
  <linearGradient id="forgeNWb" x1="0" y1="0" x2=".28" y2="1">
    <stop stop-color="#ff8951"/><stop offset=".2" stop-color="#d93b32"/><stop offset=".73" stop-color="#9e1e35"/><stop offset="1" stop-color="#541934"/>
  </linearGradient>
  <linearGradient id="forgeNWg" x1="0" y1="0" x2=".25" y2="1">
    <stop stop-color="#fffaca"/><stop offset=".36" stop-color="#ffd775"/><stop offset=".7" stop-color="#e87e37"/><stop offset="1" stop-color="#963232"/>
  </linearGradient>
</defs>
<g stroke="#31172d" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
  <path fill="url(#forgeNWm)" d="M72 148 Q183 68 330 87 L417 219 Q451 300 530 360 Q441 300 393 347 Q379 300 347 290 Q310 278 276 329 Q258 262 219 258 Q187 255 144 300 Q143 229 183 187 Q139 188 86 230 Q102 163 172 127 Q120 126 72 148Z"/>
  <g stroke="none">
    <path fill="#691031" opacity=".68" d="M102 195 Q145 126 278 109 Q194 112 113 132 Q177 95 324 92 L395 174 L361 153 L395 235 Q352 163 337 161 Q324 185 319 204 L315 177 Q304 216 289 235 Q310 155 305 146 Q274 155 246 191 L256 166 Q210 193 165 260 Q193 184 283 129 Q198 144 156 173 L180 148Z"/>
    <path fill="#f8512a" d="M95 215 Q138 195 168 187 Q151 184 128 192 Q151 166 212 144 Q166 149 141 166 Q177 136 241 124 Q160 135 106 193 L125 182Z"/>
    <path fill="#ff9b44" d="M91 222 Q140 185 183 187 L210 174 Q173 179 161 176 Q208 149 247 141 Q198 146 145 175 L155 169 Q131 175 111 199 L131 190Z"/>
    <path fill="#ffcf64" d="M106 207 Q136 183 160 182 Q149 183 135 190 L140 184 Q116 195 106 207Z"/>
    <path fill="#ff8438" d="M148 289 Q187 254 217 255 Q250 253 272 305 Q248 255 243 228 L238 243 Q227 212 249 188 Q216 215 211 230 Q204 212 232 182 Q185 208 177 253 L176 233Z"/>
    <path fill="#ffbe62" d="M149 291 Q192 249 219 254 Q197 242 209 215 Q191 234 190 246 L189 233 Q181 250 166 265 L169 252Z"/>
    <path fill="#ffe38b" d="M168 270 Q182 254 193 254 L190 250Z"/>
    <path fill="#ff9b3f" d="M277 321 Q304 280 340 285 Q372 288 391 332 Q368 267 357 216 L347 247 Q333 201 334 173 Q315 217 319 253 L310 233 Q308 276 287 289 L296 265Z"/>
    <path fill="#ffda76" d="M279 318 Q303 284 337 284 L328 277 Q328 266 322 250 Q322 278 307 281 L309 273Z"/>
    <path fill="#ff8139" d="M395 340 Q436 304 508 347 Q460 312 411 249 L430 292 Q408 281 386 240 Q403 282 405 312 L399 304Z"/>
    <path fill="#ffd26e" d="M396 337 Q422 314 454 321 Q436 315 416 309 L424 316 L410 314Z"/>
    <path fill="#6c1432" opacity=".52" d="M211 250 Q252 207 296 149 Q273 209 269 277 L255 263 Q262 232 282 186 Q254 227 211 250ZM345 288 Q354 280 354 240 Q372 301 389 319 L365 244 L380 261 Q359 198 339 168 Q350 238 345 288Z"/>
  </g>
  <g fill="none" stroke-width="1.55" stroke="#8b2237" opacity=".75">
    <path d="M120 175 Q163 137 258 119 M177 186 Q209 156 268 132 M184 225 Q237 170 284 144 M181 246 Q218 195 245 188 M218 247 Q225 228 244 207 M249 253 Q261 214 277 192 M299 269 Q314 230 318 200 M332 266 Q322 235 333 199 M379 293 Q362 255 361 231 M439 308 Q404 281 390 249"/>
  </g>
  <path fill="url(#forgeNWb)" d="M70 148 Q142 82 254 77 Q299 68 339 84 L332 103 Q293 95 239 103 Q162 107 70 148Z"/>
  <path fill="#ff8951" stroke="none" d="M95 133 Q173 80 266 82 L245 88 Q298 79 326 87 Q221 87 163 110 L176 102Z"/>
  <path fill="none" stroke="#ffce7a" stroke-width="2" d="M124 115 Q163 94 211 86 M274 82 L300 82"/>
  <path fill="url(#forgeNWb)" d="M323 93 Q251 96 192 130 L200 130 Q117 158 86 229 Q136 169 222 137 Q265 115 330 109Z"/>
  <path fill="url(#forgeNWb)" d="M326 97 Q252 139 222 174 L217 173 Q145 238 143 302 Q164 246 224 193 L236 189 Q267 152 335 117Z"/>
  <path fill="url(#forgeNWb)" d="M323 105 Q285 160 276 231 L271 242 Q269 300 276 330 Q283 280 291 240 L298 231 Q307 166 345 112Z"/>
  <path fill="url(#forgeNWb)" d="M328 111 Q342 183 362 229 L362 241 Q386 294 393 347 Q401 295 378 234 L381 225 Q372 188 350 113Z"/>
  <path fill="none" stroke="#ff8951" stroke-width="3" d="M116 188 Q167 141 263 116 M165 254 Q190 203 273 142 M277 280 Q277 196 310 142 M386 274 L371 230 L353 167"/>
  <path fill="#8e1836" d="M530 371 Q486 337 411 270 Q393 271 379 244 L399 249 Q367 192 347 151 L323 118 Q306 110 315 90 Q322 71 350 87 Q378 97 395 136 L439 221 Q482 264 547 343 Q557 357 541 368Z"/>
  <path fill="#d93b32" stroke="none" d="M534 363 Q476 315 439 253 L415 242 L412 226 Q375 154 345 122 Q317 115 317 100 Q337 71 371 109 L366 98 Q386 113 432 224 Q495 285 544 349Z"/>
  <path fill="#f95638" stroke="none" d="M326 90 Q358 86 376 122 L364 116 Q397 161 423 211 Q395 155 357 137 L367 138 L345 114 L341 104Z"/>
  <path fill="#ff8951" stroke="none" d="M346 88 Q364 90 383 123 L372 114 L411 179 L400 168 Q418 200 432 223 L414 211 L391 153 L384 152 Q370 108 346 88ZM442 235 Q478 266 542 346 L503 309 L512 323 Q470 289 442 235Z"/>
  <path fill="#581731" stroke="none" d="M435 254 Q462 302 524 359 Q501 348 483 334 L484 339 L413 265 L428 268 L418 257ZM395 202 Q375 177 352 136 L376 157 L369 155Z"/>
  <path fill="#d93b32" stroke-width="3.5" d="M349 92 Q354 77 367 67 Q347 71 332 84 Q318 72 293 70 Q307 82 305 94 L284 101 Q305 102 311 118 L296 132 Q326 129 336 116 Q353 115 353 96Z"/>
  <path fill="url(#forgeNWg)" d="M331 99 Q346 55 395 52 Q368 64 363 91 Q355 108 331 99Z"/>
  <path fill="#fff9c9" stroke="none" d="M338 92 Q354 62 384 57 Q359 66 350 88Z"/>
  <path fill="url(#forgeNWg)" stroke-width="3" d="M313 97 Q295 82 277 92 Q293 92 300 107Z M424 222 Q423 201 447 183 Q438 199 443 216 Q443 225 434 230Z"/>
  <path fill="#f15432" stroke-width="2.8" d="M327 95 L336 110 L324 121 L307 111Z M423 214 L441 222 L441 238 L429 244 L409 232Z M445 241 L458 245 L464 260 L446 258 L436 248Z M467 267 L480 270 L491 284 L478 286 L465 278Z"/>
  <path fill="none" stroke="#ffd27c" stroke-width="2.4" d="M315 109 L326 100 L329 106 M414 231 L424 219 L433 222 M443 247 L448 245 L456 248 M471 273 L479 274 M449 205"/>
  <path fill="#ffe397" stroke="none" d="M235 176 l4 7 -4 5 -4 -7Z M289 223 l5 7 -5 7 -4 -6Z M368 219 l6 6 -2 8 -6 -7Z M202 126 l8 1 -2 4 -9 -1Z"/>
</g>`;
const wingFar = `<defs>
  <linearGradient id="forgeFWm" gradientUnits="userSpaceOnUse" x1="495" y1="56" x2="397" y2="264">
    <stop stop-color="#311735"/><stop offset=".38" stop-color="#6e1b46"/><stop offset=".71" stop-color="#af2a42"/><stop offset="1" stop-color="#f3573c"/>
  </linearGradient>
  <linearGradient id="forgeFWb" x1="0" y1="0" x2=".5" y2="1">
    <stop stop-color="#d54d4d"/><stop offset=".32" stop-color="#991c39"/><stop offset=".76" stop-color="#631538"/><stop offset="1" stop-color="#3e1736"/>
  </linearGradient>
  <linearGradient id="forgeFWg" x1=".75" y1="0" x2="0" y2="1">
    <stop stop-color="#fff4b6"/><stop offset=".48" stop-color="#ffb362"/><stop offset="1" stop-color="#a33a3d"/>
  </linearGradient>
</defs>
<g stroke="#31172d" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
  <path fill="url(#forgeFWm)" d="M305 44 Q386 17 491 64 L537 95 Q595 223 559 352 Q519 275 458 291 Q461 225 388 226 Q408 188 384 161 Q367 139 317 143 Q344 94 393 78 Q353 51 305 44Z"/>
  <g stroke="none">
    <path fill="#431b42" d="M334 126 Q388 66 491 69 L502 81 Q450 89 413 124 Q440 87 461 80 Q408 87 370 111 L382 96Z"/>
    <path fill="#cb3a4a" d="M327 138 Q378 100 427 98 Q400 104 381 123 L399 117 L369 138 Q346 133 327 138Z"/>
    <path fill="#f97f56" d="M331 137 Q346 122 372 117 L357 127 Q377 119 388 121 L368 133Z"/>
    <path fill="#c03946" d="M396 218 Q429 189 443 145 Q449 180 439 201 L460 182 L447 215 L465 199 L451 251 Q434 221 396 218Z"/>
    <path fill="#ff814f" d="M399 221 L425 192 L421 205 L434 194 L430 217 L443 210 L441 232Z"/>
    <path fill="#ca3544" d="M465 285 Q489 247 504 175 Q518 235 506 258 L527 226 L525 269 L533 257 L544 312 Q504 277 465 285Z"/>
    <path fill="#ff8755" d="M464 286 L484 258 L484 267 L500 245 L497 275 L513 267 L523 292 Q496 278 464 286Z"/>
  </g>
  <path fill="none" stroke="#6f2043" stroke-width="1.6" d="M361 126 Q408 86 464 77 M382 144 Q431 94 479 85 M415 202 Q448 109 477 100 M448 217 Q457 142 492 104 M483 252 Q510 175 504 117 M519 263 Q520 221 509 188"/>
  <path fill="url(#forgeFWb)" d="M305 44 Q406 5 507 62 L496 84 Q410 33 305 44Z"/>
  <path fill="url(#forgeFWb)" d="M316 144 Q364 94 410 86 Q455 72 503 82 L497 63 Q389 49 316 144Z"/>
  <path fill="url(#forgeFWb)" d="M388 227 Q410 142 463 97 L491 67 L508 91 Q433 147 388 227Z"/>
  <path fill="url(#forgeFWb)" d="M458 293 Q459 193 481 133 L482 116 L499 77 L516 98 Q494 178 492 183 Q490 225 458 293Z"/>
  <path fill="none" stroke="#eb6762" stroke-width="2.5" d="M337 37 Q410 23 476 52 M372 99 Q423 64 482 69 M414 171 Q444 122 476 97 M471 218 Q475 174 489 133"/>
  <path fill="url(#forgeFWb)" d="M549 359 Q540 317 541 257 Q524 241 526 225 L536 233 Q529 158 493 97 Q472 94 479 71 Q488 50 517 59 Q549 77 568 153 L586 208 Q596 230 581 262 Q588 315 566 358Z"/>
  <path fill="#a62743" stroke="none" d="M547 308 Q557 279 551 244 L558 215 Q540 121 503 90 L519 71 Q547 95 563 160 L563 147 L582 220 L570 245 L574 238 Q581 290 559 341 L562 300Z"/>
  <path fill="#f57560" stroke="none" d="M504 60 Q532 63 547 113 L538 97 Q552 118 564 168 L553 145 Q539 107 511 86 Z M564 164 L582 210 L578 223 L570 206Z M574 255 Q583 283 566 315 L573 278Z"/>
  <path fill="#b33649" stroke-width="3" d="M503 57 Q483 46 460 50 L473 60 L453 70 Q476 70 479 81 L465 94 Q485 92 502 85 L515 69Z"/>
  <path fill="url(#forgeFWg)" d="M499 72 Q521 19 573 22 Q539 32 534 64 Q526 83 499 72Z"/>
  <path fill="#fff2b7" stroke="none" d="M508 65 Q526 32 560 25 Q529 35 517 61Z"/>
  <path fill="url(#forgeFWg)" stroke-width="3" d="M475 64 Q464 47 443 51 Q458 55 464 71Z M574 195 Q583 172 599 165 Q589 182 592 203 L584 214Z"/>
  <path fill="#bd3546" stroke-width="3" d="M490 61 L509 74 L496 87 L481 77Z M573 204 L588 216 L580 236 L561 233 L558 219Z M569 241 L580 247 L573 261 L562 256Z"/>
  <path fill="none" stroke="#ffab72" stroke-width="2.1" d="M486 74 L491 66 L501 72 M563 221 L574 209 L582 215 M566 246 L573 246"/>
</g>`;

const ink = '#31172d';
const grad = (name: string, colors: string[], x = 0, y = 1) =>
  '<linearGradient id="' +
  name +
  '" x2="' +
  x +
  '" y2="' +
  y +
  '">' +
  colors.map((c, i) => '<stop offset="' + i / (colors.length - 1) + '" stop-color="' + c + '"/>').join('') +
  '</linearGradient>';
const defs =
  '<defs>' +
  grad('burn', ['#ffb460', '#fa5e37', '#d62e30', '#961731', '#45182f'], 0.16) +
  grad('hide', ['#fb7040', '#e63d34', '#8c1739', '#451735'], 0.25) +
  grad('gold', ['#fffaad', '#ffbe62', '#e27034', '#983238'], 0.4) +
  grad('night', ['#ab3451', '#701e44', '#461638', '#221a36']) +
  grad('horn', ['#fffdd4', '#ffd68d', '#cb6238']) +
  grad('flame', ['#ffe485', '#ffb317', '#ff4a09', '#df152a'], 1, 0) +
  '</defs>';
const p = (d: string, fill: string, sw = 0, color = ink) =>
  '<path d="' +
  d +
  '" fill="' +
  (fill[0] === '#' || fill === 'none' ? fill : 'url(#' + fill + ')') +
  '" stroke="' +
  (sw ? color : 'none') +
  '" stroke-width="' +
  sw +
  '" stroke-linecap="round" stroke-linejoin="round"/>';
const line = (d: string, c = ink, w = 3) => p(d, 'none', w, c);
const group = (s: string, tr: string) => '<g transform="' + tr + '">' + s + '</g>';
const detail = (x: number, y: number, angle: number, k = 1) =>
  group(
    p('M-10 -4Q-2 2 9 -6Q6 5 -1 10Q-9 4 -10 -4Z', 'burn', 1.5, '#8b1b32') + line('M-7 -2Q0 1 6 -3', '#ffab5f', 1.6),
    'translate(' + x + ' ' + y + ') rotate(' + angle + ') scale(' + k + ')'
  );
const spikes = (entries: number[][]) =>
  entries
    .map(([x, y, rx, z]) =>
      group(
        p('M-14 7Q-6 -2 -20 -38Q-3 -32 16 2L9 9Z', 'gold', 3.3) + line('M-16 -32Q-6 -19 -3 -6', '#fffbc0', 2.5),
        'translate(' + x + ' ' + y + ') rotate(' + rx + ') scale(' + z + ')'
      )
    )
    .join('');
const body =
  spikes([
    [319, 379, -22, 0.78],
    [345, 359, -19, 0.85],
    [374, 350, -17, 0.92],
    [406, 340, -15, 1]
  ]) +
  p(
    'M310 398Q334 353 398 341Q466 330 510 318C579 296 640 321 650 375C667 453 594 499 538 493Q478 491 432 472C388 459 333 472 310 430Q303 419 310 398Z',
    'burn',
    5
  ) +
  p('M329 387Q384 345 461 353Q501 355 544 328Q494 388 446 390Q394 383 329 408Z', '#fa6240') +
  p('M400 428Q468 464 554 435Q619 423 646 374C658 439 598 500 526 488Q478 484 430 465Z', 'gold', 3, '#70162e') +
  line(
    'M448 446Q462 469 488 480 M477 446Q502 477 523 486 M511 443Q543 480 565 486 M552 437Q581 465 606 465 M580 428Q603 441 631 437',
    '#9a3234',
    3
  ) +
  p('M351 386Q411 406 450 388L427 410L495 390Q459 428 418 429Q368 422 342 416Z', 'hide') +
  [
    [443, 411, -8],
    [466, 413, -20],
    [489, 408, -20],
    [510, 396, -30],
    [463, 432, -12, 0.75],
    [487, 428, -24, 0.75],
    [510, 420, -32, 0.8],
    [424, 351, 10],
    [450, 350, -14],
    [475, 346, -28]
  ]
    .map(([x, y, angle, k]) => detail(x, y, angle, k))
    .join('');
const neck =
  spikes([
    [557, 325, -38, 0.92],
    [575, 304, -31, 1.08],
    [593, 277, -31, 1.06],
    [613, 255, -25, 1.18],
    [639, 232, -21, 1.1],
    [676, 217, -6, 0.83]
  ]) +
  p(
    'M538 363Q561 334 581 290C610 230 662 203 718 212Q751 219 748 260Q745 287 715 294C666 315 684 414 620 449Q580 463 543 423Z',
    'burn',
    4.7
  ) +
  p(
    'M736 246Q702 258 683 269Q636 291 630 365Q628 400 599 424L615 448C680 417 665 325 711 302Q734 293 742 276Z',
    'gold',
    3,
    '#7e2130'
  ) +
  line(
    'M688 270Q703 289 722 292 M664 284Q678 304 697 311 M648 303Q661 321 684 331 M638 328Q653 345 676 350 M632 353Q645 366 669 372 M626 382Q645 395 660 393 M615 405Q632 416 648 417',
    '#9f3631',
    3
  ) +
  p('M543 358Q588 325 598 283L606 308L635 252L629 283Q605 340 591 346L584 329L553 381Z', '#ff8b43') +
  [
    [603, 341, -45, 1.18],
    [617, 316, -45],
    [627, 293, -30],
    [646, 269, -30],
    [662, 252, -32],
    [589, 371, -45, 1.2],
    [610, 363, -30, 1],
    [601, 386, -24, 0.9]
  ]
    .map(([x, y, angle, k]) => detail(x, y, angle, k))
    .join('') +
  line('M583 290Q609 234 662 223', '#ffbd64', 4);
const tail =
  spikes([
    [314, 392, -15, 0.7],
    [282, 410, -10, 0.68],
    [245, 425, -4, 0.6],
    [211, 428, 0, 0.5]
  ]) +
  p('M380 364C301 370 283 438 181 427Q150 432 168 456C230 493 326 440 396 453Q420 396 380 364Z', 'burn', 4.5) +
  p('M171 449C237 478 311 413 381 431L386 452C307 440 231 489 168 456Z', 'gold', 2.5, '#791c39') +
  line('M192 454L200 464 M218 452L228 464 M246 446L260 459 M277 439L292 452 M308 433L326 446', '#8a2435', 2.5) +
  line('M187 432Q243 440 292 403', '#ffb256', 3.6) +
  [
    [286, 425, -22, 0.82],
    [259, 436, -21, 0.76],
    [233, 440, -19, 0.62]
  ]
    .map(([x, y, angle, k]) => detail(x, y, angle, k))
    .join('');
const tip =
  spikes([
    [156, 424, 4, 0.43],
    [137, 419, 0, 0.42],
    [121, 412, 0, 0.39]
  ]) +
  p('M195 430Q126 426 103 371Q95 350 93 329Q71 321 72 349Q74 427 170 456Q214 458 195 430Z', 'burn', 4.5) +
  line('M79 367Q101 434 172 450', '#ffbd5f', 4) +
  p('M88 363L58 358L70 340Q37 314 56 257Q62 285 89 293L106 271Q119 317 88 363Z', 'gold', 4.6) +
  p('M85 354Q53 299 61 289Q77 317 92 305Q99 327 85 354Z', '#e84024') +
  line('M67 311L84 341', '#fff59b', 4);
function foot(x: number, y: number, far = false) {
  return group(
    p('M-17 -46Q11 -57 20 -43L24 -23Q58 -22 58 -6L40 2H-22Q-32 -1 -23 -16Z', far ? 'night' : 'hide', 4.2) +
      (far ? '' : line('M-14 -39Q8 -27 22 -39 M-19 -29Q-2 -18 23 -27', '#ff8d47', 3.5)) +
      [0, 1, 2]
        .map(i =>
          group(
            p('M-2 0Q2 -15 13 -14Q25 -12 30 4L18 0Q7 -1 -2 0Z', far ? 'gold' : 'horn', 2.8),
            'translate(' + (29 - 20 * i) + ' ' + (-5 + i * 3) + ')'
          )
        )
        .join(''),
    'translate(' + x + ' ' + y + ')'
  );
}
function hind(far: boolean) {
  const k = far ? 'night' : 'burn';
  return group(
    p(
      'M337 380C358 345 418 353 433 398C452 439 432 472 409 484L339 536L318 565L275 548L292 519L271 495L308 499L348 459C318 436 319 403 337 380Z',
      k,
      5
    ) +
      p(
        'M416 422Q418 454 387 477L322 522L302 514L353 459L337 446L347 464Q423 470 416 422Z',
        far ? '#451c32' : '#931835'
      ) +
      p('M321 435L300 413Q311 439 339 457L325 433Z', far ? 'night' : 'gold', 3) +
      (far
        ? ''
        : line('M342 396Q361 365 391 371 M309 514L357 475', '#ffb059', 5) +
          [
            [349, 411, 25, 1.25],
            [372, 410, 12, 1.1],
            [392, 406, 3, 0.92],
            [363, 432, 15, 1],
            [384, 428, 3, 0.8]
          ]
            .map(([x, y, angle, k]) => detail(x, y, angle, k))
            .join('')) +
      p('M292 517Q311 515 321 540L315 571L274 567L279 539Z', far ? 'night' : 'hide', 3.8) +
      foot(293, 593, far),
    far ? 'translate(115 -3) scale(.95 .946)' : 'translate(0 0)'
  );
}
function fore(far: boolean) {
  return group(
    p(
      'M536 399C564 374 608 397 606 435L587 487Q596 503 600 524L597 564L556 568Q540 526 534 495L504 480L529 472Q516 430 536 399Z',
      far ? 'night' : 'burn',
      4.8
    ) +
      p('M547 462Q569 479 597 459L582 492L554 497L531 475Z', far ? 'night' : 'hide', 3.4) +
      (far
        ? ''
        : line('M543 410Q561 395 580 409 M583 505L592 548', '#ffac55', 4) +
          detail(552, 440, -5, 1.2) +
          detail(574, 443, -6, 1) +
          p('M537 482Q562 496 594 477L589 493L552 507Z', 'gold', 3) +
          p('M546 509Q573 520 594 498L599 517Q575 535 553 527Z', 'gold', 3)) +
      foot(578, 593, far),
    far ? 'translate(43 -4) skewX(7) scale(.94 .949)' : 'translate(0 0)'
  );
}
const fire =
  p(
    'M858 277C940 267 956 198 1032 191L1006 210Q1062 219 1144 161L1113 211L1168 204Q1073 239 1151 252L1129 268Q1117 297 1165 336L1103 318L1129 358Q1058 321 1008 345Q969 350 947 309Q909 290 858 298Z',
    'flame',
    3,
    '#e85416'
  ) +
  p(
    'M857 285C963 267 962 229 1074 222L1033 251L1137 235L1079 274L1123 317L1026 290L1034 311Q963 304 944 290Z',
    '#ffe852'
  ) +
  p('M866 285L1030 256L1004 280L1061 289L1003 288L1020 299Z', '#ffffd5');
const layers: [string, string | null, number, number, string][] = [
  ['wing_far', 'body', 560, 352, wingFar],
  ['back_foot', 'body', 462, 396, hind(true)],
  ['far_claw', 'body', 619, 406, fore(true)],
  ['tail_end', 'tail', 181, 441, tip],
  ['tail', 'body', 363, 414, tail],
  ['body', null, 490, 416, body],
  ['neck', 'body', 590, 371, neck],
  ['haunch', 'body', 379, 404, hind(false)],
  ['claw', 'body', 562, 418, fore(false)],
  ['wing', 'body', 528, 363, wing],
  ['jaw', 'head', 763, 274, jaw],
  ['head', 'neck', 712, 248, head],
  ['flame', 'head', 861, 282, fire]
];
export function dragonParts() {
  const parts = layers.map(([name, parent, x, y, img]) => ({
    name,
    parent,
    pivot: [x, y] as [number, number],
    svg:
      '<svg xmlns="http://www.w3.org/2000/svg" width="1180" height="680" viewBox="0 0 1180 680">' +
      defs +
      img +
      '</svg>'
  }));

  const clip = (name: string, duration: number, keys: object[], loop = false) => ({
    name,
    duration,
    loop,
    keys,
    units: 'world',
    slots: { flame: name === 'attack' ? [{ at: 0 }, { at: 0.38, attachment: 'flame' }, { at: 0.77 }] : [{ at: 0 }] }
  });
  const clips = [
    clip(
      'idle',
      3.2,
      [
        {
          at: 0.24,
          pose: {
            neck: { rotate: 2 },
            head: { rotate: -2 },
            tail: { rotate: 4 },
            tail_end: { rotate: 6 },
            wing: { rotate: -2 },
            wing_far: { rotate: -2 }
          }
        },
        {
          at: 0.49,
          pose: {
            neck: { rotate: 4 },
            head: { rotate: -3 },
            jaw: { rotate: -3 },
            tail: { rotate: -1 },
            tail_end: { rotate: 5 },
            wing: { rotate: -4 },
            wing_far: { rotate: -3 }
          }
        },
        {
          at: 0.74,
          pose: {
            neck: { rotate: 1 },
            head: { rotate: -2 },
            jaw: { rotate: -1 },
            tail: { rotate: -4 },
            tail_end: { rotate: -5 },
            wing: { rotate: -1 },
            wing_far: { rotate: -2 }
          }
        }
      ],
      true
    ),
    clip(
      'move',
      1.24,
      [
        {
          at: 0.18,
          pose: {
            body: { y: 12 },
            neck: { rotate: -3 },
            tail: { rotate: 6 },
            wing: { rotate: 12, scaleY: -0.39 },
            wing_far: { rotate: 4, scaleY: -0.45 },
            haunch: { rotate: -11 },
            claw: { rotate: 9 },
            far_claw: { rotate: -10 },
            back_foot: { rotate: 12 }
          }
        },
        {
          at: 0.44,
          pose: {
            body: { y: 21 },
            neck: { rotate: -1 },
            head: { rotate: 2 },
            tail: { rotate: 7 },
            tail_end: { rotate: 8 },
            wing: { rotate: 15, scaleY: -0.72 },
            wing_far: { rotate: 10, scaleY: -0.64 },
            haunch: { rotate: -5 },
            claw: { rotate: 6 }
          }
        },
        {
          at: 0.7,
          pose: {
            body: { y: 4 },
            neck: { rotate: 2 },
            head: { rotate: -1 },
            tail: { rotate: -3 },
            tail_end: { rotate: 6 },
            wing: { rotate: 3, scaleY: -0.15 },
            wing_far: { rotate: 4, scaleY: -0.21 },
            haunch: { rotate: 10 },
            claw: { rotate: -8 },
            far_claw: { rotate: 9 },
            back_foot: { rotate: -8 }
          }
        }
      ],
      true
    ),
    clip('attack', 1.8, [
      {
        at: 0.22,
        pose: {
          neck: { rotate: 10 },
          head: { rotate: 2 },
          jaw: { rotate: -9 },
          tail: { rotate: 4 },
          wing: { rotate: -4 },
          wing_far: { rotate: -2 }
        }
      },
      {
        at: 0.38,
        pose: {
          neck: { rotate: 0 },
          head: { rotate: -4 },
          jaw: { rotate: -16 },
          flame: { scaleX: -0.85, scaleY: -0.68 },
          tail: { rotate: -4 },
          wing: { rotate: 8 },
          wing_far: { rotate: 4 }
        }
      },
      {
        at: 0.48,
        events: ['hit'],
        pose: {
          neck: { rotate: -4 },
          head: { rotate: -2 },
          jaw: { rotate: -22 },
          flame: { scaleX: -0.04, scaleY: -0.05 },
          tail_end: { rotate: -7 }
        }
      },
      {
        at: 0.61,
        pose: {
          neck: { rotate: -3 },
          head: { rotate: 1 },
          jaw: { rotate: -19 },
          flame: { scaleX: -0.13, scaleY: -0.27 },
          tail: { rotate: 4 },
          wing: { rotate: 4 }
        }
      },
      { at: 0.69, pose: { head: { rotate: 0 }, flame: { scaleX: -0.05, scaleY: 0.03 } } },
      {
        at: 0.77,
        pose: {
          neck: { rotate: -1 },
          jaw: { rotate: -12 },
          flame: { scaleX: -0.92, scaleY: -0.77 },
          wing: { rotate: 2 }
        }
      },
      { at: 0.88, pose: { neck: { rotate: 2 }, head: { rotate: -2 }, jaw: { rotate: -1 } } }
    ]),
    clip('hit', 0.6, [
      {
        at: 0.2,
        pose: {
          neck: { rotate: 9 },
          head: { rotate: 5 },
          jaw: { rotate: -10 },
          wing: { rotate: 8 },
          wing_far: { rotate: 6 },
          tail: { rotate: -7 }
        }
      },
      {
        at: 0.55,
        pose: {
          neck: { rotate: -3 },
          head: { rotate: -3 },
          jaw: { rotate: -2 },
          wing: { rotate: -1 },
          tail_end: { rotate: -6 }
        }
      }
    ])
  ];
  return { width: 1180, height: 680, parts, clips };
}
